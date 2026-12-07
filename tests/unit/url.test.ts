import { describe, expect, it } from 'vitest';
import { findSite, normalizeBaseUrl, originPattern } from '../../src/lib/url';

describe('normalizeBaseUrl', () => {
  it('lowercases the host, keeps a sub-path without trailing slash', () => {
    expect(normalizeBaseUrl('https://Example.com/redmine/')).toEqual({ ok: true, url: 'https://example.com/redmine' });
  });

  it('keeps the port and drops a bare trailing slash', () => {
    expect(normalizeBaseUrl('http://redmine:3000/')).toEqual({ ok: true, url: 'http://redmine:3000' });
  });

  it('trims and drops query and hash', () => {
    expect(normalizeBaseUrl('  https://r.example/a/b?x=1#top  ')).toEqual({ ok: true, url: 'https://r.example/a/b' });
  });

  it('drops the default port and every trailing slash', () => {
    expect(normalizeBaseUrl('https://r.example:443/redmine//')).toEqual({ ok: true, url: 'https://r.example/redmine' });
  });

  it('rejects input without a scheme', () => {
    expect(normalizeBaseUrl('example.com')).toEqual({ ok: false, error: 'invalid' });
  });

  it('rejects schemes other than http and https', () => {
    expect(normalizeBaseUrl('ftp://x')).toEqual({ ok: false, error: 'scheme' });
  });

  it('rejects empty input and credentials', () => {
    expect(normalizeBaseUrl('   ')).toEqual({ ok: false, error: 'invalid' });
    expect(normalizeBaseUrl('https://user:pw@r.example/')).toEqual({ ok: false, error: 'invalid' });
  });
});

describe('originPattern', () => {
  it('drops the port and the path', () => {
    expect(originPattern('http://redmine:3000')).toBe('http://redmine/*');
    expect(originPattern('https://example.com/redmine')).toBe('https://example.com/*');
  });
});

describe('findSite', () => {
  const sites = ['https://example.com/redmine', 'http://redmine:3000'];

  it('matches the base path and paths under it', () => {
    expect(findSite(sites, 'https://example.com/redmine')).toBe('https://example.com/redmine');
    expect(findSite(sites, 'https://example.com/redmine/')).toBe('https://example.com/redmine');
    expect(findSite(sites, 'https://example.com/redmine/issues?x=1')).toBe('https://example.com/redmine');
    expect(findSite(sites, 'http://redmine:3000/projects/a')).toBe('http://redmine:3000');
  });

  it('does not match another port', () => {
    expect(findSite(sites, 'http://redmine:3001/projects')).toBeNull();
    expect(findSite(sites, 'http://redmine/projects')).toBeNull();
  });

  it('does not match a path that only shares a prefix', () => {
    expect(findSite(sites, 'https://example.com/redmine2/issues')).toBeNull();
    expect(findSite(sites, 'https://example.com/')).toBeNull();
  });

  it('does not match another scheme or host', () => {
    expect(findSite(sites, 'http://example.com/redmine')).toBeNull();
    expect(findSite(sites, 'http://other.test/')).toBeNull();
  });

  it('picks the longest matching base path, whatever the order', () => {
    const nested = ['https://ex.com', 'https://ex.com/redmine'];
    expect(findSite(nested, 'https://ex.com/redmine/issues')).toBe('https://ex.com/redmine');
    expect(findSite([...nested].reverse(), 'https://ex.com/redmine/issues')).toBe('https://ex.com/redmine');
    expect(findSite(nested, 'https://ex.com/projects')).toBe('https://ex.com');
  });

  it('ignores unparsable input', () => {
    expect(findSite(['not a url'], 'http://redmine:3000/')).toBeNull();
    expect(findSite(sites, 'nonsense')).toBeNull();
  });
});
