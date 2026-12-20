'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PinGroups = require('../src/shared/pin-groups');

test('group labels and badges derive from group ids', () => {
  assert.equal(PinGroups.groupNumber('g3'), 3);
  assert.equal(PinGroups.groupNumber('other'), 0);
  assert.equal(PinGroups.groupLabel('g2'), 'Group 2');
  assert.equal(PinGroups.groupLabel(''), '');
  assert.equal(PinGroups.groupBadge('g12'), 'G12');
  assert.equal(PinGroups.groupBadge(null), '');
});

test('groupMembers returns only pins in the same group', () => {
  const a = { id: 'a', groupId: 'g1' };
  const b = { id: 'b', groupId: 'g1' };
  const c = { id: 'c', groupId: 'g2' };
  const lone = { id: 'd', groupId: null };
  const pins = [a, b, c, lone];
  assert.deepEqual(PinGroups.groupMembers(pins, a).map((pin) => pin.id), ['a', 'b']);
  assert.deepEqual(PinGroups.groupMembers(pins, c).map((pin) => pin.id), ['c']);
  assert.deepEqual(PinGroups.groupMembers(pins, lone).map((pin) => pin.id), ['d']);
  assert.deepEqual(PinGroups.groupMembers(pins, { id: 'x', groupId: null }).map((pin) => pin.id), ['x']);
  assert.deepEqual(PinGroups.groupMembers(pins, null), []);
  assert.deepEqual(PinGroups.groupMembers(pins, { id: 'x', groupId: 'g9' }), []);
});

test('summarizeGroups counts members and sorts by group number', () => {
  const pins = [
    { id: 'a', groupId: 'g10' },
    { id: 'b', groupId: 'g2' },
    { id: 'c', groupId: 'g10' },
    { id: 'd', groupId: null },
    { id: 'e', groupId: 'g2' },
    { id: 'f', groupId: 'g2' }
  ];
  assert.deepEqual(PinGroups.summarizeGroups(pins), [
    { id: 'g2', label: 'Group 2', count: 3 },
    { id: 'g10', label: 'Group 10', count: 2 }
  ]);
  assert.deepEqual(PinGroups.summarizeGroups([]), []);
});
