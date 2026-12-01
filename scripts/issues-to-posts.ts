// Turns the repository owner's labeled GitHub Issues into posts.
//
// An issue is published only when its author is the repository owner and it
// has at least one writing label. Top alone does not publish. Pull requests,
// other people's issues, and issues without a writing label are ignored.
// Generated files are named issue-<number>.md, so an edit updates the same
// post. Hand-written Markdown stays in the collection and is still counted.
// The script writes only src/content/posts and the README index, and it
// refuses to run when the ref is main.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const WRITING_LABELS = ['一些记录', '一些思考', '技术文章'] as const
export const TOP_LABEL = 'Top'
export const PUBLISH_BRANCH = 'deploy-cn'
export const SITE_URL = 'https://blog.xiaolongge.online'
export const POSTS_INDEX_START = '<!-- posts:start -->'
export const POSTS_INDEX_END = '<!-- posts:end -->'

export const LABEL_DEFINITIONS = [
  {
    name: '一些记录',
    color: 'b7143d',
    description: '生活与日常。带这个标签的 Issue 会发到博客。',
  },
  {
    name: '一些思考',
    color: '2645d5',
    description: '想法与随记。带这个标签的 Issue 会发到博客。',
  },
  {
    name: '技术文章',
    color: 'f6c7fc',
    description: '技术笔记。带这个标签的 Issue 会发到博客。',
  },
  {
    name: 'Top',
    color: '5ef969',
    description: '可选。置顶一篇已经会发布的文章。只加这个标签不会发布。',
  },
] as const

const POSTS_DIR = new URL('../src/content/posts/', import.meta.url)
const README_URL = new URL('../README.md', import.meta.url)
const EXCERPT_LENGTH = 80

export type GitHubLabel = { name: string } | string

export type IssueLike = {
  number: number
  title: string
  body: string | null
  created_at: string
  user: { login: string } | null
  labels: GitHubLabel[]
  pull_request?: unknown
}

export type CommentLike = {
  body: string | null
  created_at: string
  user: { login: string } | null
}

export type IndexedPost = {
  title: string
  link: string
  pubDate: string
  labels: string[]
  top: boolean
}

export type RepoSettings = {
  has_issues: boolean
  default_branch: string
}

export type PublishDecision = { ok: true; branch: string } | { ok: false; reason: string }

export type SyncPlan = {
  writes: Map<string, string>
  deletes: string[]
}

type LabelDefinition = (typeof LABEL_DEFINITIONS)[number]

export function labelNames(issue: IssueLike) {
  return issue.labels.flatMap((label) => {
    if (typeof label === 'string') return label ? [label] : []
    return label.name ? [label.name] : []
  })
}

// Closed issues stay published. Removing every writing label, or deleting the
// issue, drops the generated file on the next sync.
export function isPublishedIssue(issue: IssueLike, owner: string) {
  if (!owner || issue.pull_request != null) return false
  if (issue.user?.login !== owner) return false
  const names = new Set(labelNames(issue))
  return WRITING_LABELS.some((label) => names.has(label))
}

export function isGeneratedPostFilename(filename: string) {
  return /^issue-\d+\.md$/.test(filename)
}

export function postFilename(number: number) {
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Invalid issue number: ${number}`)
  }
  return `issue-${number}.md`
}

export function resolvePublishBranch(ref: string): PublishDecision {
  if (!ref.startsWith('refs/heads/')) {
    return { ok: false, reason: `Refusing to write posts from ${ref || 'an empty ref'}.` }
  }
  const branch = ref.slice('refs/heads/'.length)
  if (!branch || branch === 'main') {
    return { ok: false, reason: 'Refusing to write posts on main.' }
  }
  return { ok: true, branch }
}

// GITHUB_TOKEN cannot change these. Joey sets them once in the repository settings.
export function manualWritingSettings(repo: RepoSettings) {
  const steps: string[] = []
  if (!repo.has_issues) {
    steps.push('Settings → General → Features: turn Issues on.')
  }
  if (repo.default_branch !== PUBLISH_BRANCH) {
    steps.push(
      `Settings → General: set the default branch to ${PUBLISH_BRANCH}. It is ${repo.default_branch}, and issue workflows run from the default branch.`,
    )
  }
  return steps
}

export function excerpt(body: string | null) {
  if (!body) return ''
  const withoutCode = body.replace(/```[\s\S]*?```/g, '\n')
  const paragraph = withoutCode
    .split(/\n\s*\n/)
    .map((part) =>
      part
        .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .find(Boolean)
  if (!paragraph) return ''
  const prefix = takeCodePoints(paragraph, EXCERPT_LENGTH)
  if (prefix.length === paragraph.length) return paragraph
  return `${prefix.trimEnd()}…`
}

export function shanghaiDay(iso: string) {
  const parts = shanghaiParts(iso)
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function shanghaiYear(iso: string) {
  return shanghaiParts(iso).year
}

export function renderIssuePost(issue: IssueLike, comments: CommentLike[], owner: string) {
  const names = new Set(labelNames(issue))
  const labels = WRITING_LABELS.filter((label) => names.has(label))
  const description = excerpt(issue.body) || labels.join(' · ')
  const frontmatter = [
    '---',
    `title: ${JSON.stringify(issue.title.trim() || '未命名')}`,
    `link: issue-${issue.number}`,
    `description: ${JSON.stringify(description)}`,
    `pubDate: '${new Date(issue.created_at).toISOString()}'`,
    `issue: ${issue.number}`,
    'labels:',
    ...labels.map((label) => `  - ${JSON.stringify(label)}`),
    ...(names.has(TOP_LABEL) ? ['top: true'] : []),
    '---',
  ].join('\n')

  let markdown = `${frontmatter}\n${(issue.body ?? '').trim()}\n`
  const supplements = ownerSupplements(comments, owner)
  if (supplements.length > 0) {
    const blocks = supplements.map(
      (comment) => `${formatShanghaiDate(comment.created_at)}\n\n${comment.body?.trim() ?? ''}`,
    )
    markdown += `\n---\n\n## 补充\n\n${blocks.join('\n\n---\n\n')}\n`
  }
  return markdown
}

export function planSync({
  issues,
  commentsByNumber,
  owner,
  generatedFilenames,
}: {
  issues: IssueLike[]
  commentsByNumber: Map<number, CommentLike[]>
  owner: string
  generatedFilenames: string[]
}): SyncPlan {
  const writes = new Map<string, string>()
  for (const issue of issues) {
    if (!isPublishedIssue(issue, owner)) continue
    writes.set(
      postFilename(issue.number),
      renderIssuePost(issue, commentsByNumber.get(issue.number) ?? [], owner),
    )
  }
  const deletes = generatedFilenames.filter(
    (filename) => isGeneratedPostFilename(filename) && !writes.has(filename),
  )
  return { writes, deletes }
}

export function parsePostFrontmatter(markdown: string, filename: string): IndexedPost {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown)
  const block = match?.[1]
  if (!block) throw new Error(`Missing frontmatter in ${filename}`)

  const data = new Map<string, string | string[]>()
  const lines = block.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ''
    const field = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line)
    if (!field) continue
    const key = field[1] ?? ''
    const raw = field[2] ?? ''
    if (raw === '') {
      const items: string[] = []
      while ((lines[index + 1] ?? '').startsWith('  - ')) {
        index += 1
        items.push(unquoteYaml((lines[index] ?? '').slice(4).trim()))
      }
      data.set(key, items)
      continue
    }
    data.set(key, unquoteYaml(raw.trim()))
  }

  const title = data.get('title')
  const link = data.get('link')
  const pubDate = data.get('pubDate')
  if (typeof title !== 'string' || typeof link !== 'string' || typeof pubDate !== 'string') {
    throw new Error(`Post ${filename} is missing title, link, or pubDate`)
  }
  const labels = data.get('labels')
  return {
    title,
    link,
    pubDate,
    labels: Array.isArray(labels) ? labels : [],
    top: data.get('top') === 'true',
  }
}

export function renderPostsIndex(posts: IndexedPost[], siteUrl = SITE_URL) {
  const base = siteUrl.replace(/\/$/, '')
  const sorted = [...posts].sort(
    (left, right) => new Date(right.pubDate).valueOf() - new Date(left.pubDate).valueOf(),
  )
  const groups: Array<{ year: string; posts: IndexedPost[] }> = []
  for (const post of sorted) {
    const year = shanghaiYear(post.pubDate)
    const last = groups[groups.length - 1]
    if (last && last.year === year) last.posts.push(post)
    else groups.push({ year, posts: [post] })
  }

  const lines = [POSTS_INDEX_START, '']
  if (groups.length === 0) lines.push('暂无文章。', '')
  for (const group of groups) {
    lines.push(`### ${group.year}（${group.posts.length}）`, '')
    for (const post of group.posts) {
      const meta = [shanghaiDay(post.pubDate)]
      if (post.labels.length > 0) meta.push(post.labels.join('、'))
      if (post.top) meta.push('置顶')
      lines.push(`- ${markdownLink(post.title, `${base}/${post.link}/`)} — ${meta.join(' · ')}`)
    }
    lines.push('')
  }
  lines.push(POSTS_INDEX_END)
  return `${lines.join('\n')}\n`
}

export function replacePostsIndex(readme: string, section: string) {
  const block = section.endsWith('\n') ? section : `${section}\n`
  if (readme.includes(POSTS_INDEX_START) && readme.includes(POSTS_INDEX_END)) {
    const pattern = new RegExp(`${POSTS_INDEX_START}[\\s\\S]*?${POSTS_INDEX_END}\\n?`)
    return readme.replace(pattern, block)
  }
  const thanks = readme.indexOf('\n## Thanks\n')
  const insertion = `\n${block}`
  if (thanks === -1) return `${readme.replace(/\s*$/, '\n')}${insertion}`
  return `${readme.slice(0, thanks)}\n${insertion}${readme.slice(thanks)}`
}

function ownerSupplements(comments: CommentLike[], owner: string) {
  return comments
    .filter((comment) => comment.user?.login === owner && comment.body?.trim())
    .sort(
      (left, right) => new Date(left.created_at).valueOf() - new Date(right.created_at).valueOf(),
    )
}

function formatShanghaiDate(iso: string) {
  const parts = shanghaiParts(iso)
  return `${parts.year} 年 ${Number(parts.month)} 月 ${Number(parts.day)} 日`
}

function shanghaiParts(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.valueOf())) throw new Error(`Invalid date: ${iso}`)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  )
  const year = parts.year
  const month = parts.month
  const day = parts.day
  if (!year || !month || !day) throw new Error(`Could not format ${iso} in Asia/Shanghai`)
  return { day, month, year }
}

function takeCodePoints(value: string, count: number) {
  let index = 0
  let taken = 0
  while (index < value.length && taken < count) {
    const codePoint = value.codePointAt(index) ?? 0
    index += codePoint > 0xffff ? 2 : 1
    taken += 1
  }
  return value.slice(0, index)
}

function unquoteYaml(value: string) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== 'string') throw new Error(`Expected a string, received ${value}`)
    return parsed
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1)
  return value
}

function markdownLink(title: string, href: string) {
  const text = title
    .replace(/\\/g, '\\\\')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\s+/g, ' ')
    .trim()
  return `[${text}](${href})`
}

async function main() {
  const ref = process.env.GITHUB_REF
  if (ref) {
    const decision = resolvePublishBranch(ref)
    if (!decision.ok) {
      console.error(decision.reason)
      process.exitCode = 1
      return
    }
  }

  const token = process.env.GITHUB_TOKEN
  const repository = process.env.GITHUB_REPOSITORY
  if (!token) {
    console.error('GITHUB_TOKEN is required.')
    process.exitCode = 1
    return
  }
  if (!repository?.includes('/')) {
    console.error('GITHUB_REPOSITORY must be owner/repo.')
    process.exitCode = 1
    return
  }
  const owner = process.env.GITHUB_REPOSITORY_OWNER || repository.split('/')[0]
  if (!owner) {
    console.error('Could not determine the repository owner.')
    process.exitCode = 1
    return
  }

  if (process.env.GITHUB_ACTIONS === 'true') {
    const ready = await ensureWritingLabels(token, repository)
    if (!ready) return
  }

  const issues = await listIssues(token, repository)
  const commentsByNumber = new Map<number, CommentLike[]>()
  for (const issue of issues) {
    if (!isPublishedIssue(issue, owner)) continue
    commentsByNumber.set(issue.number, await listComments(token, repository, issue.number))
  }

  const postsDir = fileUrlPath(POSTS_DIR)
  const generatedFilenames = (await readdir(postsDir)).filter(isGeneratedPostFilename)
  const plan = planSync({ issues, commentsByNumber, owner, generatedFilenames })
  await applyPlan(postsDir, plan)
  await writePostsIndex(postsDir)
  console.log(`published ${plan.writes.size} issue post(s); removed ${plan.deletes.length}`)
}

// Creates the writing labels. Returns false when Issues are still off, without
// failing the job: GITHUB_TOKEN cannot turn Issues on or move the default branch.
async function ensureWritingLabels(token: string, repository: string) {
  const settings = asRepo(await github(token, `/repos/${repository}`))
  const steps = manualWritingSettings(settings)
  for (const step of steps) console.error(step)
  try {
    for (const label of LABEL_DEFINITIONS) await ensureLabel(token, repository, label)
  } catch (error) {
    if (settings.has_issues) throw error
    console.error(error instanceof Error ? error.message : error)
    console.error('Writing labels were not created because Issues are off.')
  }
  if (!settings.has_issues) {
    console.error('Issues are off, so posts were left unchanged.')
    return false
  }
  return true
}

async function ensureLabel(token: string, repository: string, label: LabelDefinition) {
  const path = `/repos/${repository}/labels/${encodeURIComponent(label.name)}`
  const existing = await github(token, path, { allow404: true })
  if (!existing) {
    await github(token, `/repos/${repository}/labels`, {
      method: 'POST',
      body: { name: label.name, color: label.color, description: label.description },
    })
    console.log(`Created label ${label.name}`)
    return
  }
  if (!isRecord(existing)) throw new Error(`Unexpected label payload for ${label.name}`)
  const color = typeof existing.color === 'string' ? existing.color.toLowerCase() : ''
  const description = typeof existing.description === 'string' ? existing.description : ''
  if (color === label.color && description === label.description) return
  await github(token, path, {
    method: 'PATCH',
    body: { color: label.color, description: label.description },
  })
  console.log(`Updated label ${label.name}`)
}

async function listIssues(token: string, repository: string) {
  const issues: IssueLike[] = []
  for (let page = 1; page <= 20; page++) {
    const batch = await github(
      token,
      `/repos/${repository}/issues?state=all&per_page=100&page=${page}`,
    )
    if (!Array.isArray(batch)) throw new Error('GitHub issues response was not a list.')
    for (const item of batch) {
      const issue = asIssue(item)
      if (issue) issues.push(issue)
    }
    if (batch.length < 100) return issues
  }
  throw new Error('Too many issues to sync in one run.')
}

async function listComments(token: string, repository: string, number: number) {
  const comments: CommentLike[] = []
  for (let page = 1; page <= 10; page++) {
    const batch = await github(
      token,
      `/repos/${repository}/issues/${number}/comments?per_page=100&page=${page}`,
    )
    if (!Array.isArray(batch)) throw new Error(`GitHub comments for #${number} were not a list.`)
    for (const item of batch) {
      const comment = asComment(item)
      if (comment) comments.push(comment)
    }
    if (batch.length < 100) return comments
  }
  throw new Error(`Too many comments on issue #${number}.`)
}

async function applyPlan(postsDir: string, plan: SyncPlan) {
  await mkdir(postsDir, { recursive: true })
  for (const [filename, content] of plan.writes) {
    if (!isGeneratedPostFilename(filename)) throw new Error(`Refusing to write ${filename}`)
    const target = join(postsDir, filename)
    const current = await readFile(target, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (current !== content) await writeFile(target, content)
  }
  for (const filename of plan.deletes) {
    if (!isGeneratedPostFilename(filename)) throw new Error(`Refusing to delete ${filename}`)
    await rm(join(postsDir, filename), { force: true })
  }
}

async function writePostsIndex(postsDir: string) {
  const names = (await readdir(postsDir)).filter((name) => name.endsWith('.md')).sort()
  const posts: IndexedPost[] = []
  for (const name of names) {
    posts.push(parsePostFrontmatter(await readFile(join(postsDir, name), 'utf8'), name))
  }
  const readmePath = fileUrlPath(README_URL)
  const readme = await readFile(readmePath, 'utf8')
  const next = replacePostsIndex(readme, renderPostsIndex(posts))
  if (next !== readme) await writeFile(readmePath, next)
}

async function github(
  token: string,
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; allow404?: boolean } = {},
) {
  const headers = new Headers({
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'joey-blog-issues-to-posts',
    'X-GitHub-Api-Version': '2022-11-28',
  })
  const init: RequestInit = { headers, method: options.method ?? 'GET' }
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    init.body = JSON.stringify(options.body)
  }
  const response = await fetch(`https://api.github.com${path}`, init)
  if (response.status === 404 && options.allow404) return null
  const text = await response.text()
  if (!response.ok) {
    throw new Error(
      `GitHub ${response.status} ${options.method ?? 'GET'} ${path}: ${text.slice(0, 400)}`,
    )
  }
  if (!text) return null
  return JSON.parse(text) as unknown
}

function asRepo(value: unknown): RepoSettings {
  if (
    !isRecord(value) ||
    typeof value.has_issues !== 'boolean' ||
    typeof value.default_branch !== 'string'
  ) {
    throw new Error('Unexpected repository payload.')
  }
  return { has_issues: value.has_issues, default_branch: value.default_branch }
}

function asIssue(value: unknown): IssueLike | null {
  if (!isRecord(value) || typeof value.number !== 'number' || typeof value.title !== 'string')
    return null
  const labels = Array.isArray(value.labels)
    ? value.labels.flatMap((label) => {
        if (typeof label === 'string') return label ? [{ name: label }] : []
        if (isRecord(label) && typeof label.name === 'string' && label.name)
          return [{ name: label.name }]
        return []
      })
    : []
  return {
    number: value.number,
    title: value.title,
    body: typeof value.body === 'string' ? value.body : null,
    created_at: typeof value.created_at === 'string' ? value.created_at : new Date(0).toISOString(),
    user: loginOf(value.user),
    labels,
    ...(value.pull_request != null ? { pull_request: value.pull_request } : {}),
  }
}

function asComment(value: unknown): CommentLike | null {
  if (!isRecord(value)) return null
  return {
    body: typeof value.body === 'string' ? value.body : null,
    created_at: typeof value.created_at === 'string' ? value.created_at : new Date(0).toISOString(),
    user: loginOf(value.user),
  }
}

function loginOf(value: unknown) {
  if (!isRecord(value) || typeof value.login !== 'string' || !value.login) return null
  return { login: value.login }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fileUrlPath(url: URL) {
  return fileURLToPath(url)
}

const entry = process.argv[1]
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
