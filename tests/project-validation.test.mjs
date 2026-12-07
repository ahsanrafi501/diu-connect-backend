import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { projectInput, projectPatch } from '../dist/projects/project-validation.js';

test('project publishing requires valid roles and editing accepts project fields only', () => {
  const id = randomUUID();
  const body = {
    title: ' Campus project ',
    description: 'Build a collaboration tool together.',
    stage: 'IDEA',
    compensationKind: 'UNPAID',
    roles: [{ title: 'Designer', capacity: 2, expectedHours: 1.25, skillIds: [id, id.toUpperCase()] }],
  };
  const valid = projectInput.parse(body);
  assert.equal(valid.title, 'Campus project');
  assert.deepEqual(valid.roles[0].skillIds, [id]);
  assert.equal(projectInput.safeParse({ ...body, ownerId: id }).success, false);
  assert.equal(projectInput.safeParse({ ...body, roles: [] }).success, false);
  assert.equal(projectInput.safeParse({ ...body, roles: [{ ...body.roles[0], capacity: 0 }] }).success, false);
  assert.equal(projectInput.safeParse({ ...body, expiresAt: '2000-01-01T00:00:00Z' }).success, false);
  assert.equal(projectPatch.safeParse({ status: 'CLOSED' }).success, false);
  assert.equal(projectPatch.safeParse({}).success, false);
  assert.equal(projectPatch.safeParse({ expiresAt: null }).success, true);
});
