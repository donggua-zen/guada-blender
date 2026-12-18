'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const GuadaBlenderPlugin = require('../index');

function makeCtx(options = {}) {
  const calls = { tools: [], skills: [], slots: [], nls: [], rpcs: {} };
  const values = options.values || {};
  const ctx = {
    calls,
    plugin: {
      id: 'guada-blender',
      dir: path.join(__dirname, '..'),
      dataDir: options.dataDir,
    },
    config: {
      getValue: async (key) => values[key],
      setValue: async () => undefined,
    },
    nls: { register: (locale) => calls.nls.push(locale) },
    slots: { register: (reg) => calls.slots.push(reg) },
    skills: { register: (def) => calls.skills.push(def) },
    tools: { register: (def) => calls.tools.push(def) },
    rpc: { register: (methods) => Object.assign(calls.rpcs, methods) },
    jobs: {
      startJob: () => 'job-test-1',
      get: () => undefined,
      cancel: () => true,
    },
  };
  return ctx;
}

test('apply(ctx) registers 13 tools, 30 skills, settings slot and rpc', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guada-blender-data-'));
  try {
    const plugin = new GuadaBlenderPlugin();
    const ctx = makeCtx({ dataDir });
    await plugin.apply(ctx);

    assert.deepEqual(
      ctx.calls.tools.map((t) => t.name).sort(),
      [
        'blender_export',
        'blender_helper_catalog',
        'blender_helper_run',
        'blender_import',
        'blender_preview',
        'blender_python',
        'blender_render',
        'blender_render_frames',
        'blender_run_script',
        'blender_scene_info',
        'blender_status',
        'blender_validate_export',
        'blender_validate_scene',
      ],
    );
    assert.equal(ctx.calls.skills.length, 30);
    assert.equal(ctx.calls.skills[0].name, 'create-3d-model');
    assert.equal(ctx.calls.slots.length, 1);
    assert.equal(ctx.calls.slots[0].name, 'settings');
    assert.deepEqual(ctx.calls.nls, ['zh', 'en']);
    for (const name of ['get_status', 'detect', 'save_config', 'test', 'test_python']) {
      assert.equal(typeof ctx.calls.rpcs[name], 'function', `rpc ${name}`);
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('blender_status reports unavailable for a missing executable', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guada-blender-data-'));
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'guada-blender-ws-'));
  try {
    const plugin = new GuadaBlenderPlugin();
    const ctx = makeCtx({
      dataDir,
      values: { blenderExecutable: 'C:/definitely/missing/blender.exe' },
    });
    await plugin.apply(ctx);
    const status = ctx.calls.tools.find((t) => t.name === 'blender_status');
    const result = await status.execute({}, { session: { workspacePath: workspace } });
    const data = JSON.parse(result.content);
    assert.equal(data.available, false);
    assert.match(data.error, /does not exist/);
    assert.equal(data.workspace, path.resolve(workspace));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test('path guard rejects paths outside the workspace', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guada-blender-data-'));
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'guada-blender-ws-'));
  try {
    const plugin = new GuadaBlenderPlugin();
    const ctx = makeCtx({
      dataDir,
      values: { blenderExecutable: process.execPath },
    });
    await plugin.apply(ctx);
    const exportTool = ctx.calls.tools.find((t) => t.name === 'blender_export');
    await assert.rejects(
      () =>
        exportTool.execute(
          { blend_path: '../../etc/passwd', output_path: 'out.glb' },
          { session: { workspacePath: workspace } },
        ),
      /must stay inside/,
    );
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
