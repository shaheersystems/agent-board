import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import type { FileSnippetResult, GitDiffResult } from "./types.ts";

const MAX_FILE_BYTES = 512_000;
const MAX_DIFF_CHARS = 180_000;

const EXT_TO_LANG: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "jsx",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".json": "json",
  ".md": "markdown",
  ".css": "css",
  ".html": "html",
  ".sql": "sql",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".sh": "bash",
  ".ps1": "powershell",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
};

function assertInsideRepo(repoPath: string, relPath: string): string {
  const root = resolve(repoPath);
  const cleaned = relPath.replace(/^\/+/, "");
  const full = resolve(root, cleaned);
  const rel = relative(root, full);
  if (rel.startsWith("..") || rel.includes(":")) {
    throw new Error(`Path escapes repository root: ${relPath}`);
  }
  return full;
}

/**
 * Parse a file ref like "src/auth.ts:10-45", "src/auth.ts#L10-L45", or "src/auth.ts".
 */
export function parseFileRef(ref: string): { path: string; startLine?: number; endLine?: number } {
  const hashMatch = ref.match(/^(.+?)#L(\d+)(?:-L?(\d+))?$/i);
  if (hashMatch) {
    const start = Number(hashMatch[2]);
    const end = hashMatch[3] ? Number(hashMatch[3]) : start + 40;
    return { path: hashMatch[1]!, startLine: start, endLine: end };
  }
  const colonMatch = ref.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  if (colonMatch) {
    const start = Number(colonMatch[2]);
    const end = colonMatch[3] ? Number(colonMatch[3]) : start + 40;
    return { path: colonMatch[1]!, startLine: start, endLine: end };
  }
  return { path: ref };
}

export function readFileSnippet(repoPath: string, fileRef: string): FileSnippetResult {
  const parsed = parseFileRef(fileRef.trim());
  const fullPath = assertInsideRepo(repoPath, parsed.path);
  if (!existsSync(fullPath)) {
    throw new Error(`File not found: ${parsed.path}`);
  }
  const st = statSync(fullPath);
  if (!st.isFile()) {
    throw new Error(`Not a regular file: ${parsed.path}`);
  }
  if (st.size > MAX_FILE_BYTES) {
    throw new Error(`File too large to preview (${st.size} bytes): ${parsed.path}`);
  }

  const raw = readFileSync(fullPath, "utf8");
  const lines = raw.split(/\r?\n/);
  const totalLines = lines.length;
  const startLine = Math.max(1, parsed.startLine ?? 1);
  const defaultEnd = parsed.startLine ? Math.min(totalLines, startLine + 80) : Math.min(totalLines, 200);
  const endLine = Math.min(totalLines, Math.max(startLine, parsed.endLine ?? defaultEnd));
  const slice = lines.slice(startLine - 1, endLine).join("\n");

  const normalizedFull = fullPath.replace(/\\/g, "/");
  const vscodeUri = `vscode://file/${normalizedFull.startsWith("/") ? normalizedFull.slice(1) : normalizedFull}:${startLine}`;

  return {
    path: parsed.path.replace(/\\/g, "/"),
    resolved_path: normalizedFull,
    start_line: startLine,
    end_line: endLine,
    total_lines: totalLines,
    language: EXT_TO_LANG[extname(fullPath).toLowerCase()] ?? "text",
    content: slice,
    vscode_uri: vscodeUri,
  };
}

function isSafeGitRef(ref: string): boolean {
  return /^[A-Za-z0-9._/~^@+-]+$/.test(ref) && !ref.startsWith("-");
}

async function runGit(repoPath: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["git", ...args], {
    cwd: repoPath,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: exitCode === 0, stdout, stderr };
}

function parseUnifiedDiff(rawDiff: string): GitDiffResult["files"] {
  const files: GitDiffResult["files"] = [];
  const chunks = rawDiff.split(/^diff --git /m);
  for (let i = 1; i < chunks.length; i++) {
    const chunk = "diff --git " + chunks[i]!;
    const headerMatch = chunk.match(/^diff --git a\/(.+?) b\/(.+?)\r?\n/);
    const filePath = headerMatch ? headerMatch[2]! : "unknown";
    let status = "modified";
    if (chunk.includes("\nnew file mode ")) status = "added";
    else if (chunk.includes("\ndeleted file mode ")) status = "deleted";
    else if (chunk.includes("\nrename from ")) status = "renamed";

    let additions = 0;
    let deletions = 0;
    const lines = chunk.split(/\r?\n/);
    for (const line of lines) {
      if (line.startsWith("+") && !line.startsWith("+++")) additions++;
      else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
    }

    files.push({
      path: filePath,
      status,
      additions,
      deletions,
      hunks: chunk,
    });
  }
  return files;
}

export async function getGitDiff(
  repoPath: string,
  opts: { commit?: string; base?: string; head?: string; branch?: string; file?: string }
): Promise<GitDiffResult> {
  const root = resolve(repoPath);
  if (!existsSync(root)) {
    throw new Error(`Repository path does not exist: ${repoPath}`);
  }

  let args: string[] = [];
  let title = "Working tree diff";

  if (opts.commit) {
    if (!isSafeGitRef(opts.commit)) throw new Error(`Invalid git commit ref: ${opts.commit}`);
    args = ["show", "--format=medium", "--patch", opts.commit];
    title = `Commit ${opts.commit}`;
  } else if (opts.base && opts.head) {
    if (!isSafeGitRef(opts.base) || !isSafeGitRef(opts.head)) {
      throw new Error("Invalid git diff range refs");
    }
    args = ["diff", `${opts.base}...${opts.head}`];
    title = `${opts.base}...${opts.head}`;
  } else if (opts.branch) {
    if (!isSafeGitRef(opts.branch)) throw new Error(`Invalid git branch ref: ${opts.branch}`);
    args = ["diff", `HEAD...${opts.branch}`];
    title = `HEAD...${opts.branch}`;
  } else {
    args = ["diff", "HEAD"];
    title = "Working tree vs HEAD";
  }

  if (opts.file) {
    assertInsideRepo(root, opts.file);
    args.push("--", opts.file);
  }

  let res = await runGit(root, args);
  // Fallback for fresh repos with no HEAD commit yet
  if (!res.ok && !opts.commit && !opts.base && !opts.branch) {
    const fallbackArgs = opts.file ? ["diff", "--", opts.file] : ["diff"];
    res = await runGit(root, fallbackArgs);
    title = "Unstaged working tree diff";
  }

  if (!res.ok) {
    throw new Error(res.stderr.trim() || `git ${args[0]} failed`);
  }

  const truncated = res.stdout.length > MAX_DIFF_CHARS;
  const rawDiff = truncated ? res.stdout.slice(0, MAX_DIFF_CHARS) : res.stdout;

  return {
    title,
    base: opts.base ?? null,
    head: opts.head ?? null,
    commit: opts.commit ?? null,
    files: parseUnifiedDiff(rawDiff),
    raw_diff: rawDiff,
    truncated,
  };
}

export async function getRepoGitInfo(repoPath: string): Promise<{
  is_git_repo: boolean;
  branch: string | null;
  dirty_count: number;
  recent_commits: Array<{ hash: string; subject: string; author: string; date: string }>;
}> {
  const root = resolve(repoPath);
  if (!existsSync(root)) {
    return { is_git_repo: false, branch: null, dirty_count: 0, recent_commits: [] };
  }
  const branchRes = await runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (!branchRes.ok) {
    return { is_git_repo: existsSync(resolve(root, ".git")), branch: null, dirty_count: 0, recent_commits: [] };
  }
  const [statusRes, logRes] = await Promise.all([
    runGit(root, ["status", "--porcelain"]),
    runGit(root, ["log", "-n", "8", "--pretty=format:%h\t%s\t%an\t%cr"]),
  ]);
  const dirtyCount = statusRes.ok
    ? statusRes.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0).length
    : 0;
  const recentCommits = logRes.ok
    ? logRes.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [hash = "", subject = "", author = "", date = ""] = line.split("\t");
          return { hash, subject, author, date };
        })
    : [];

  return {
    is_git_repo: true,
    branch: branchRes.stdout.trim() || null,
    dirty_count: dirtyCount,
    recent_commits: recentCommits,
  };
}
