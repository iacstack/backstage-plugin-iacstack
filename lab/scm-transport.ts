// Test only. Exercise the installed SDKs and Scaffolder handlers without a remote write.
import assert from 'node:assert/strict';
import { ConfigReader } from '@backstage/config';

export type File = { path: string; content: string };
export type Receipt = { head: string; base: string; files: File[]; url: string };
export function transport(
  project: string,
  base: string,
  revision: string,
  provider: 'github' | 'gitlab' = 'github',
  enterprise = false,
) {
  const gh = provider === 'github';
  const host = gh ? (enterprise ? 'github.example.test' : 'github.com') : 'gitlab.example.test';
  const root = 'https://' + host + '/' + project;
  const config = new ConfigReader({
    integrations: {
      [provider]: [
        {
          host,
          token: 'simulated-transport-only',
          ...(enterprise ? { apiBaseUrl: 'https://' + host + '/api/v3' } : {}),
          ...(!gh ? { baseUrl: 'https://' + host, apiBaseUrl: 'https://' + host + '/api/v4' } : {}),
        },
      ],
    },
  });
  const receipts: Receipt[] = [];
  const proposals: { title: string; description: string }[] = [];
  const refs = new Set<string>(),
    blobs = new Map<string, string>();
  const requests: string[] = [];
  const merged: Record<string, unknown> = {};
  const files = new Map<string, string>();
  const writes: string[] = [];
  const faults = {
    race: false,
    fork: false,
    stale: false,
    failed: false,
    badUrl: false,
    denied: false,
    unauthorized: false,
    rate: false,
    disconnect: false,
    wrongRef: false,
    wrongDiff: false,
    tampered: false,
    moved: false,
  };
  const previous = globalThis.fetch;
  const api = gh && !enterprise ? 'api.github.com' : host;
  const prefix = gh
    ? (enterprise ? '/api/v3' : '') + '/repos/' + project
    : '/api/v4/projects/' + project;
  let pending: File[] = [];
  let sequence = 0;
  const oid = () => (++sequence).toString(16).padStart(40, '0');
  const missing = () => Response.json({ message: 'Not Found' }, { status: 404 });
  const heads = new Map<string, string>();
  const revisionOf = (name: string) =>
    name === base && faults.moved && heads.size ? 'd'.repeat(40) : (heads.get(name) ?? revision);
  const branch = (name: string) =>
    name === base || refs.has(name)
      ? Response.json(
          gh
            ? {
                ref: 'refs/heads/' + (faults.wrongRef ? 'other' : name),
                object: { sha: revisionOf(name) },
              }
            : {
                name: faults.wrongRef ? 'other' : name,
                commit: { id: faults.stale && name !== base ? 'd'.repeat(40) : revisionOf(name) },
              },
        )
      : missing();
  const record = (head: string, branchName: string) => {
    assert.equal(branchName, base);
    assert.ok(refs.has(head));
    const url = faults.badUrl
      ? 'https://outside.invalid/review'
      : root + (gh ? '/pull/' : '/-/merge_requests/') + (receipts.length + 1);
    receipts.push({ head, base, files: pending, url });
    if (faults.disconnect) throw new TypeError('local transport disconnected');
    return Response.json(
      gh
        ? { number: receipts.length, html_url: url, base: { ref: base } }
        : { iid: receipts.length, web_url: url },
      { status: 201 },
    );
  };
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const u = new URL(req.url);
    if (u.hostname !== api) {
      if (['localhost', '127.0.0.1'].includes(u.hostname)) return previous(input, init);
      throw Error('Unexpected external request in SCM lab');
    }
    const path =
      enterprise && u.pathname === '/api/graphql' ? '/graphql' : decodeURIComponent(u.pathname);
    assert.ok(path === prefix || path.startsWith(prefix + '/') || (gh && path === '/graphql'));
    const suffix = path.slice(prefix.length);
    requests.push(req.method + ' ' + path);
    const get = req.method === 'GET';
    if (!get && path !== '/graphql') writes.push(suffix);
    const data = get ? {} : await req.json();
    if (faults.rate)
      return Response.json(
        { message: 'rate limit' },
        { status: requests.length === 1 ? 429 : 403 },
      );
    if (faults.unauthorized) return Response.json({ message: 'unauthorized' }, { status: 401 });
    const diff = faults.wrongDiff
      ? [...pending, { path: '.ci/extra.yml', content: 'unexpected' }]
      : pending;
    if (faults.denied) return Response.json({ message: 'provider unavailable' }, { status: 403 });
    if (get && suffix === (gh ? '/pulls/1' : '/merge_requests/1')) return Response.json(merged);
    if (get && suffix === (gh ? '/pulls' : '/merge_requests'))
      return Response.json(
        receipts.map(({ head, url }, i) =>
          gh
            ? {
                number: i + 1,
                state: 'open',
                title: proposals[i].title,
                body: proposals[i].description,
                base: { sha: revision, ref: base, repo: { full_name: project } },
                head: { sha: revisionOf(head), ref: head, repo: { full_name: project } },
                html_url: url,
                auto_merge: null,
              }
            : {
                ...proposals[i],
                iid: i + 1,
                state: 'opened',
                source_project_id: 1,
                target_project_id: 1,
                source_branch: head,
                target_branch: base,
                sha: revisionOf(head),
                web_url: url,
                merge_when_pipeline_succeeds: false,
              },
        ),
      );
    if (!get && (suffix === '/pulls' || suffix === '/merge_requests'))
      proposals.push({ title: data.title, description: data.body ?? data.description });
    if (gh) {
      if (get && suffix === '')
        return Response.json(
          { permissions: { push: !faults.fork } },
          { headers: { 'x-oauth-scopes': 'repo' } },
        );
      if (get && suffix.startsWith('/git/ref/heads/'))
        return branch(suffix.slice('/git/ref/heads/'.length));
      if (get && suffix.startsWith('/git/trees/')) {
        const commit = suffix.slice('/git/trees/'.length);
        assert.ok(commit === revision || [...heads.values()].includes(commit));
        const source =
          commit === revision
            ? files
            : new Map(pending.map((f) => [f.path, faults.tampered ? 'modified' : f.content]));
        const tree = Array.from(source, ([path, content]) => {
          const sha = oid();
          blobs.set(sha, content);
          return { path, mode: '100644', type: 'blob', sha, size: Buffer.byteLength(content) };
        });
        return Response.json({ truncated: false, tree });
      }
      if (get && suffix.startsWith('/git/blobs/')) {
        const content = blobs.get(suffix.split('/').pop()!);
        assert.ok(content);
        return Response.json({
          encoding: 'base64',
          content: Buffer.from(content).toString('base64'),
        });
      }
      if (get && suffix.startsWith('/commits/')) {
        const sha = suffix.split('/').pop();
        assert.ok([...heads.values()].includes(sha!));
        return Response.json({
          sha,
          parents: [{ sha: revision }],
          files: diff.map((f) => {
            const id = oid();
            blobs.set(id, faults.tampered ? 'modified' : f.content);
            return { status: 'added', filename: f.path, sha: id };
          }),
        });
      }
      if (get && suffix === '/commits') {
        assert.equal(u.searchParams.get('sha'), base);
        return Response.json([
          { sha: faults.stale ? 'd'.repeat(40) : revision, commit: { tree: { sha: revision } } },
        ]);
      }
      assert.equal(req.method, 'POST');
      if (path === '/graphql')
        return Response.json({
          data: {
            repository: { ref: faults.race ? { associatedPullRequests: { edges: [] } } : null },
          },
        });
      if (suffix === '/git/blobs') {
        const sha = oid();
        assert.equal(data.encoding, 'base64');
        blobs.set(sha, Buffer.from(data.content, 'base64').toString());
        return Response.json({ sha });
      }
      if (suffix === '/git/trees') {
        assert.equal(data.base_tree, revision);
        pending = data.tree.map((f: { path: string; mode: string; sha: string }) => {
          assert.equal(f.mode, '100644');
          const content = blobs.get(f.sha);
          assert.ok(content);
          return { path: f.path, content };
        });
        return Response.json({ sha: oid() });
      }
      if (suffix === '/git/commits') {
        assert.deepEqual(data.parents, [revision]);
        return Response.json({ sha: oid() });
      }
      if (suffix === '/git/refs') {
        assert.match(data.ref, /^refs\/heads\/iacstack\/[a-f0-9]{32}$/);
        const name = data.ref.slice(11);
        if (refs.has(name)) return Response.json({ message: 'exists' }, { status: 422 });
        refs.add(name);
        heads.set(name, data.sha);
        return branch(name);
      }
      if (suffix === '/pulls' && !faults.failed) return record(data.head.split(':')[1], data.base);
    } else {
      if (get && suffix.startsWith('/repository/branches/'))
        return branch(suffix.slice('/repository/branches/'.length));
      if (get && suffix.startsWith('/repository/files/')) {
        const commit = u.searchParams.get('ref');
        assert.ok(commit === revision || [...heads.values()].includes(commit!));
        const path = suffix.slice('/repository/files/'.length);
        const content =
          commit === revision
            ? files.get(path)
            : faults.tampered
              ? 'modified'
              : pending.find((f) => f.path === path)?.content;
        return content
          ? Response.json({
              file_path: path,
              execute_filemode: false,
              commit_id: commit,
              encoding: 'base64',
              size: Buffer.byteLength(content),
              content: Buffer.from(content).toString('base64'),
            })
          : missing();
      }
      if (get && suffix.startsWith('/repository/commits/')) {
        const id = suffix.split('/')[3];
        assert.ok([...heads.values()].includes(id));
        if (suffix.endsWith('/diff'))
          return Response.json(
            diff.map((f) => ({
              new_path: f.path,
              new_file: true,
              b_mode: '100644',
              renamed_file: false,
              deleted_file: false,
            })),
          );
        return Response.json({ id, parent_ids: [revision] });
      }
      assert.equal(req.method, 'POST');
      if (suffix === '/repository/branches') {
        const name = data.branch ?? u.searchParams.get('branch');
        assert.equal(data.ref ?? u.searchParams.get('ref'), base);
        assert.match(name, /^iacstack\/[a-f0-9]{32}$/);
        if (refs.has(name) || faults.race)
          return Response.json({ message: 'exists' }, { status: 400 });
        refs.add(name);
        return branch(name);
      }
      if (suffix === '/repository/commits') {
        assert.ok(refs.has(data.branch));
        pending = data.actions.map(
          (f: { action: string; encoding: string; file_path: string; content: string }) => {
            assert.equal(f.action, 'create');
            assert.equal(f.encoding, 'base64');
            return { path: f.file_path, content: Buffer.from(f.content, 'base64').toString() };
          },
        );
        const id = oid();
        heads.set(data.branch, id);
        return Response.json({ id });
      }
      if (suffix === '/merge_requests' && !faults.failed)
        return record(data.source_branch, data.target_branch);
    }
    return Response.json({ message: 'No route' }, { status: 400 });
  };
  return {
    config,
    merged,
    heads,
    receipts,
    refs,
    files,
    writes,
    requests,
    faults,
    host,
    stop() {
      globalThis.fetch = previous;
    },
  };
}
