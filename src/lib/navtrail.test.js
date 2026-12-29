import test from 'node:test';
import assert from 'node:assert/strict';
import { viewToggleTrail } from './navtrail.js';

const width = trail => trail.segments.reduce((n, segment) => n + segment.text.length, 0);

test('the view toggle brackets the current view and links the other, with the brackets taking the spaces', () => {
  const text = viewToggleTrail('text', '/a/', '/a/cover/');
  const cover = viewToggleTrail('cover', '/a/', '/a/cover/');
  assert.deepEqual(text.segments.map(s => s.text), ['[TEXT]', '::', ' COVER ']);
  assert.deepEqual(cover.segments.map(s => s.text), [' TEXT ', '::', '[COVER]']);
  assert.equal(width(text), 15);
  assert.equal(width(cover), 15);
  assert.equal(text.segments[2].href, '/a/cover/');
  assert.equal(cover.segments[0].href, '/a/');
  assert.equal(text.segments[0].href, undefined);
  assert.equal(text.segments[2].tabindex, -1);
  assert.ok('data-view-toggle' in text.segments[2].attrs);
});
