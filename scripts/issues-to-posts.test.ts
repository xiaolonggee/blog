import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'
import {
  TOP_LABEL,
  WRITING_LABELS,
  excerpt,
  isGeneratedPostFilename,
  isPublishedIssue,
  parsePostFrontmatter,
  planSync,
  renderIssuePost,
  renderPostsIndex,
  manualWritingSettings,
  replacePostsIndex,
  resolvePublishBranch,
  type CommentLike,
  type IssueLike,
} from './issues-to-posts.ts'

const owner = 'xiaolonggee'

function issue(overrides: Partial<IssueLike> = {}): IssueLike {
  return {
    number: 7,
    title: '抱抱',
    body: '今天把孩子抱了一会儿。\n\n第二段不进摘要。',
    created_at: '2026-11-02T15:00:00Z',
    user: { login: owner },
    labels: [{ name: '一些记录' }],
    ...overrides,
  }
}

function comment(body: string, login = owner, createdAt = '2026-11-30T15:00:00Z'): CommentLike {
  return { body, created_at: createdAt, user: { login } }
}

describe('isPublishedIssue', () => {
  test('publishes the owner when a writing label is present', () => {
    expect(isPublishedIssue(issue(), owner)).toBe(true)
    expect(isPublishedIssue(issue({ labels: [{ name: '一些思考' }] }), owner)).toBe(true)
    expect(isPublishedIssue(issue({ labels: ['技术文章'] }), owner)).toBe(true)
    expect(
      isPublishedIssue(issue({ labels: [{ name: '技术文章' }, { name: 'bug' }] }), owner),
    ).toBe(true)
    expect(
      isPublishedIssue(issue({ labels: [{ name: '一些记录' }, { name: TOP_LABEL }] }), owner),
    ).toBe(true)
  })

  test('ignores other people, unlabeled issues, Top alone, and pull requests', () => {
    expect(isPublishedIssue(issue({ user: { login: 'someone-else' } }), owner)).toBe(false)
    expect(isPublishedIssue(issue({ user: null }), owner)).toBe(false)
    expect(isPublishedIssue(issue({ labels: [] }), owner)).toBe(false)
    expect(isPublishedIssue(issue({ labels: [{ name: 'bug' }] }), owner)).toBe(false)
    expect(isPublishedIssue(issue({ labels: [{ name: TOP_LABEL }] }), owner)).toBe(false)
    expect(
      isPublishedIssue(issue({ pull_request: { url: 'https://example.test/pull/7' } }), owner),
    ).toBe(false)
    expect(isPublishedIssue(issue(), '')).toBe(false)
  })
})

describe('renderIssuePost', () => {
  test('keeps one stable file and leaves other comments out', () => {
    const markdown = renderIssuePost(
      issue({
        title: 'Note: "hello"',
        labels: [{ name: 'bug' }, { name: '技术文章' }, { name: '一些记录' }, { name: TOP_LABEL }],
      }),
      [comment('   '), comment('陌生人的评论', 'someone-else'), comment('后来又补了一句。')],
      owner,
    )

    expect(markdown).toContain('link: issue-7\n')
    expect(markdown).toContain('issue: 7\n')
    expect(markdown).toContain('title: "Note: \\"hello\\""\n')
    expect(markdown).toContain('description: "今天把孩子抱了一会儿。"\n')
    expect(markdown).toContain("pubDate: '2026-11-02T15:00:00.000Z'\n")
    expect(markdown).toContain('  - "一些记录"\n  - "技术文章"\n')
    expect(markdown).not.toContain('bug')
    expect(markdown).toContain('top: true\n')
    expect(markdown).toContain('今天把孩子抱了一会儿。\n\n第二段不进摘要。')
    expect(markdown).toContain('\n---\n\n## 补充\n\n2026 年 11 月 30 日\n\n后来又补了一句。\n')
    expect(markdown).not.toContain('陌生人的评论')

    const parsed = parsePostFrontmatter(markdown, 'issue-7.md')
    expect(parsed).toMatchObject({
      title: 'Note: "hello"',
      link: 'issue-7',
      labels: ['一些记录', '技术文章'],
      top: true,
    })
  })

  test('separates the owner’s later comments and falls back to labels', () => {
    const markdown = renderIssuePost(
      issue({ body: '   ', title: '  ' }),
      [
        comment('第一句。', owner, '2026-11-30T15:00:00Z'),
        comment('第二句。', owner, '2026-11-30T16:30:00Z'),
      ],
      owner,
    )
    expect(markdown).toContain('title: "未命名"\n')
    expect(markdown).toContain('description: "一些记录"\n')
    expect(markdown.indexOf('第一句。')).toBeLessThan(markdown.indexOf('第二句。'))
    expect(markdown).toContain('2026 年 12 月 1 日\n\n第二句。')
    expect(markdown).toContain('\n\n---\n\n')
  })

  test('takes the description from the first paragraph, not a code block', () => {
    expect(excerpt('```\ncode\n```\n\n正文摘要。')).toBe('正文摘要。')
    expect(excerpt('字'.repeat(81))).toBe(`${'字'.repeat(80)}…`)
    expect(excerpt(null)).toBe('')
  })
})

describe('planSync', () => {
  test('updates the same issue file and deletes posts that no longer qualify', () => {
    const first = planSync({
      issues: [issue(), issue({ number: 8, user: { login: 'someone-else' }, title: '不要发布' })],
      commentsByNumber: new Map(),
      owner,
      generatedFilenames: ['issue-9.md', '2026-11-02.md', '../data/moments/secret.json'],
    })
    expect([...first.writes.keys()]).toEqual(['issue-7.md'])
    expect(first.deletes).toEqual(['issue-9.md'])
    expect(first.writes.get('issue-7.md')).toContain('title: "抱抱"')

    const edited = planSync({
      issues: [issue({ title: '抱抱之后' })],
      commentsByNumber: new Map(),
      owner,
      generatedFilenames: ['issue-7.md'],
    })
    expect([...edited.writes.keys()]).toEqual(['issue-7.md'])
    expect(edited.writes.get('issue-7.md')).toContain('title: "抱抱之后"')
    expect(edited.deletes).toEqual([])
  })

  test('does not treat the diary filename as a generated post', () => {
    expect(isGeneratedPostFilename('issue-12.md')).toBe(true)
    expect(isGeneratedPostFilename('2026-11-02.md')).toBe(false)
    expect(isGeneratedPostFilename('issue-12-notes.md')).toBe(false)
    expect(isGeneratedPostFilename('../data/moments/1.json')).toBe(false)
  })
})

describe('yearly index', () => {
  test('counts the existing diary and groups a year boundary in Shanghai', () => {
    const diary = parsePostFrontmatter(
      readFileSync(new URL('../src/content/posts/2026-11-02.md', import.meta.url), 'utf8'),
      '2026-11-02.md',
    )
    const index = renderPostsIndex([
      diary,
      {
        title: '跨年',
        link: 'issue-2',
        pubDate: '2026-12-31T16:30:00.000Z',
        labels: ['一些思考'],
        top: true,
      },
    ])
    expect(index).toContain('### 2027（1）')
    expect(index).toContain('### 2026（1）')
    expect(index.indexOf('### 2027')).toBeLessThan(index.indexOf('### 2026'))
    expect(index).toContain(
      '[上下文将满：Agent 设计、抱抱与带娃规划](https://blog.xiaolongge.online/2026-11-02/) — 2026-11-02',
    )
    expect(index).toContain('一些思考 · 置顶')

    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    expect(readme).toContain(renderPostsIndex([diary]).trim())
    expect(readme).toContain('GameMCU')
    expect(readme).toContain('hyoban.cc')
  })

  test('replaces only the generated section', () => {
    const readme =
      '# hyoban.cc\n\nhello\n\n<!-- posts:start -->\nold\n<!-- posts:end -->\n\n## Thanks\n\nGameMCU\n'
    const next = replacePostsIndex(readme, '<!-- posts:start -->\n\nnew\n\n<!-- posts:end -->\n')
    expect(next).toContain('hello')
    expect(next).toContain('GameMCU')
    expect(next).toContain('new')
    expect(next).not.toContain('old')
  })
})

describe('publish target', () => {
  test('refuses main and keeps every other branch on itself', () => {
    expect(resolvePublishBranch('refs/heads/main')).toEqual({
      ok: false,
      reason: 'Refusing to write posts on main.',
    })
    expect(resolvePublishBranch('refs/heads/deploy-cn')).toEqual({ ok: true, branch: 'deploy-cn' })
    expect(resolvePublishBranch('refs/heads/cursor/issues-writing-workflow-bcf8')).toEqual({
      ok: true,
      branch: 'cursor/issues-writing-workflow-bcf8',
    })
    expect(resolvePublishBranch('refs/pull/1/merge').ok).toBe(false)
    expect(resolvePublishBranch('').ok).toBe(false)
  })

  test('names the settings GITHUB_TOKEN cannot change', () => {
    expect(manualWritingSettings({ has_issues: true, default_branch: 'deploy-cn' })).toEqual([])
    const steps = manualWritingSettings({ has_issues: false, default_branch: 'main' })
    expect(steps.join('\n')).toContain('turn Issues on')
    expect(steps.join('\n')).toContain('deploy-cn')
    expect(steps.join('\n')).not.toContain('administration')
  })
})

describe('writing docs and workflow', () => {
  test('documents every writing label and refuses to publish from main', () => {
    const doc = readFileSync(new URL('../docs/writing.md', import.meta.url), 'utf8')
    for (const label of WRITING_LABELS) expect(doc).toContain(label)
    expect(doc).toContain(TOP_LABEL)
    expect(doc).toContain('deploy-cn')
    expect(doc).toContain('main')

    const workflow = readFileSync(
      new URL('../.github/workflows/issues-to-posts.yml', import.meta.url),
      'utf8',
    )
    expect(workflow).toContain("github.ref != 'refs/heads/main'")
    expect(workflow).toContain('github.event.issue.user.login == github.repository_owner')
    expect(workflow).toContain('github.event.issue.pull_request == null')
    expect(doc).toContain('Settings → General')
    expect(doc).not.toContain('administration')
    expect(workflow).toContain('[ "$branch" = "main" ]')
    expect(workflow).toContain('actions: write')
    expect(workflow).toContain('contents: write')
    expect(workflow).toContain('issues: write')
    expect(workflow).not.toContain('administration')
    expect(workflow).toContain('github.token')
    expect(workflow).not.toContain('secrets.')
    expect(workflow).toContain('deploy-cn.yml --ref deploy-cn')
    expect(workflow).toContain('git push origin "HEAD:${branch}"')
  })
})
