import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

import { expect, test, type Page } from "@playwright/test";

// The 3D viewer (M27-08). Every model here is constructed in this file: a
// flat shape with a two-colour picture, laid out as `battlehoned char model`
// writes it (one .glb with its PNG inside, the same PNG beside it, a facts
// .json). No game data.

const MODEL_PAGE = "/c/sandgraal-rizzen";

/** A 4×4 PNG, red on the left and green on the right. */
function png(): Buffer {
  const crc = (data: Buffer): number => {
    let c = 0xffffffff;
    for (const byte of data) {
      c ^= byte;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (kind: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(kind, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0]);
  const red = [220, 30, 30];
  const green = [30, 200, 60];
  const row = [0, ...red, ...red, ...green, ...green];
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from([...row, ...row, ...row, ...row]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A .glb of one textured, lopsided quad; `image` is how it names its picture. */
function glb(image: "inside" | { uri: string }, picture: Buffer = png()): Buffer {
  const parts: Buffer[] = [];
  const views: { buffer: 0; byteOffset: number; byteLength: number }[] = [];
  let size = 0;
  const view = (data: Buffer): number => {
    views.push({ buffer: 0, byteOffset: size, byteLength: data.length });
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    parts.push(padded);
    size += padded.length;
    return views.length - 1;
  };
  const f32 = (values: number[]) => Buffer.from(new Float32Array(values).buffer);
  view(f32([-1, -1, 0, 1, -1, 0, 0.4, 1, 0, -1, 0.6, 0]));
  view(f32([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]));
  view(f32([0, 1, 1, 1, 0.7, 0, 0, 0]));
  view(Buffer.from(new Uint32Array([0, 1, 2, 0, 2, 3]).buffer));
  const images =
    image === "inside" ? [{ name: "body", bufferView: view(picture), mimeType: "image/png" }] : [{ uri: image.uri }];
  const document = {
    asset: { version: "2.0", generator: "constructed" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-1, -1, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 3, componentType: 5125, count: 6, type: "SCALAR" },
    ],
    bufferViews: views,
    buffers: [{ byteLength: size }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 }, doubleSided: true }],
    images,
    textures: [{ source: 0 }],
  };
  let text = Buffer.from(JSON.stringify(document), "utf8");
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const head = (a: number, b: number) => {
    const out = Buffer.alloc(8);
    out.writeUInt32LE(a, 0);
    out.writeUInt32LE(b, 4);
    return out;
  };
  const top = Buffer.alloc(12);
  top.write("glTF", 0, "ascii");
  top.writeUInt32LE(2, 4);
  top.writeUInt32LE(12 + 8 + text.length + 8 + size, 8);
  return Buffer.concat([top, head(text.length, 0x4e4f534a), text, head(size, 0x004e4942), ...parts]);
}

const FACTS = JSON.stringify({
  schema_version: 1,
  version: "0.0.0.0",
  character: "Constructed/Tester",
  gear_saved_ns: 1_760_000_000_000_000_000,
  gear_drawn: false,
  gear_why: "constructed test model",
  stand_in: null,
  rest_pose: "Drawn in its rest pose.",
  likeness: "A constructed likeness sentence.",
  sheathed: null,
});

const file = (name: string, buffer: Buffer) => ({ name, mimeType: "application/octet-stream", buffer });

/** Opens the page and, once it is quiet, records every request that leaves the browser. */
async function open(page: Page): Promise<string[]> {
  // Next prefetches a link when it scrolls into view, at a moment of its own.
  // With no link ever "in view", every request counted below is the viewer's.
  await page.addInitScript(() => {
    window.IntersectionObserver = class {
      readonly root = null;
      readonly rootMargin = "";
      readonly scrollMargin = "";
      readonly thresholds = [];
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  });
  await page.goto(MODEL_PAGE);
  await page.getByTestId("model-fold").locator("summary").first().click();
  // The 3D library comes after the page is idle; it is in before anything is counted.
  await expect(page.getByTestId("model-viewer")).toHaveAttribute("data-library", "ready");
  await page.waitForLoadState("networkidle");
  // The gear's icons load as they scroll near: let them, so what is counted below is the viewer's.
  await page.evaluate(() => {
    for (const img of document.images) img.loading = "eager";
  });
  await page.waitForLoadState("networkidle");
  const sent: string[] = [];
  page.context().on("request", (request) => {
    if (!/^(blob|data):/.test(request.url())) sent.push(`${request.method()} ${request.url()}`);
  });
  page.on("websocket", (socket) => sent.push(`WS ${socket.url()}`));
  return sent;
}

const stage = (page: Page) => page.getByTestId("model-stage");

test("a picked folder is drawn, turns and zooms, and nothing is requested", async ({ page }, info) => {
  const folder = info.outputPath("Tester-folder");
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/Tester.glb`, glb("inside"));
  writeFileSync(`${folder}/Tester.body.png`, png());
  writeFileSync(`${folder}/Tester.json`, FACTS);

  const sent = await open(page);
  await expect(page.getByTestId("model-panel").getByTestId("local-command-text")).toContainText("battlehoned char model");
  await page.getByTestId("pick-folder").setInputFiles(folder);

  await expect(stage(page)).toHaveAttribute("data-state", "shown");
  const canvas = stage(page).locator("canvas");
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId("model-facts")).toContainText("No gear drawn: constructed test model.");
  await expect(page.getByTestId("model-facts")).toContainText("A constructed likeness sentence.");
  await expect(page.getByTestId("model-textures-failed")).toHaveCount(0);

  await canvas.scrollIntoViewIfNeeded();
  const before = await canvas.screenshot();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("the canvas has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const turned = await canvas.screenshot();
  expect(turned.equals(before)).toBe(false);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await canvas.screenshot()).equals(turned)).toBe(false);

  await page.waitForTimeout(300);
  expect(sent).toEqual([]);
});

test("loose files, several models: the newest first, each can be chosen", async ({ page }) => {
  const sent = await open(page);
  await page
    .getByTestId("pick-files")
    .setInputFiles([file("Alpha.glb", glb("inside")), file("Beta.glb", glb("inside")), file("notes.txt", Buffer.from("x"))]);
  await expect(stage(page)).toHaveAttribute("data-state", "shown");
  const choice = page.getByTestId("model-choice");
  await expect(choice.locator("option")).toHaveCount(2);
  await choice.selectOption({ label: "Beta" });
  await expect(stage(page)).toHaveAttribute("data-state", "shown");
  await expect(stage(page).locator("canvas")).toHaveCount(1);
  expect(sent).toEqual([]);
});

test("a model that names its picture by file takes it from the picked files", async ({ page }) => {
  const sent = await open(page);
  await page
    .getByTestId("pick-files")
    .setInputFiles([file("Tester.glb", glb({ uri: "Tester.body.png" })), file("Tester.body.png", png())]);
  await expect(stage(page)).toHaveAttribute("data-state", "shown");
  await expect(page.getByTestId("model-textures-failed")).toHaveCount(0);
  expect(sent).toEqual([]);
});

const FAILURES: [string, { name: string; mimeType: string; buffer: Buffer }[], string][] = [
  ["a picture was not picked", [file("Tester.glb", glb({ uri: "Tester.body.png" }))], "not picked: Tester.body.png"],
  [
    "it points at a web address",
    [file("Tester.glb", glb({ uri: "https://example.invalid/Tester.body.png" }))],
    "an address outside your files",
  ],
  ["it is not a model", [file("Tester.glb", Buffer.from("not a model at all, only words"))], "not a .glb model file"],
  ["it was cut short", [file("Tester.glb", glb("inside").subarray(0, 200))], "incomplete or damaged"],
  ["there is no .glb", [file("Tester.body.png", png())], "no .glb file"],
];

for (const [what, files, says] of FAILURES) {
  test(`a failed load says why: ${what}`, async ({ page }) => {
    const sent = await open(page);
    await page.getByTestId("pick-files").setInputFiles(files);
    await expect(page.getByTestId("model-error")).toContainText(says);
    await expect(stage(page)).toBeHidden();
    expect(sent).toEqual([]);
  });
}

test("a picture that cannot be read is said, and the model is still drawn", async ({ page }) => {
  const sent = await open(page);
  await page.getByTestId("pick-files").setInputFiles([file("Tester.glb", glb("inside", Buffer.from("not a picture")))]);
  await expect(stage(page)).toHaveAttribute("data-state", "shown");
  await expect(page.getByTestId("model-textures-failed")).toBeVisible();
  expect(sent).toEqual([]);
});

test("the page's own scripts do not carry the 3D library", async ({ page, request }) => {
  const html = await (await request.get(MODEL_PAGE)).text();
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(scripts.length).toBeGreaterThan(0);
  const bodies = await Promise.all(scripts.map(async (src) => (await request.get(src)).text()));
  expect(bodies.filter((body) => body.includes("WebGLRenderer"))).toEqual([]);
  // It does arrive, unasked for by any pick.
  const late = page.waitForResponse(async (r) => r.url().endsWith(".js") && (await r.text()).includes("WebGLRenderer"));
  await page.goto(MODEL_PAGE);
  await late;
});

test("the viewer is closed below the gear, and its old address leads to the page", async ({ page }) => {
  await page.goto(`${MODEL_PAGE}/model`);
  await expect(page).toHaveURL(new RegExp(`${MODEL_PAGE}$`));
  await expect(page.getByTestId("paperdoll").getByTestId("model-placeholder")).toHaveCount(0);
  await expect(page.getByTestId("model-placeholder")).toBeHidden();
  const gear = await page.getByTestId("paperdoll").boundingBox();
  const fold = await page.getByTestId("model-fold").boundingBox();
  if (!gear || !fold) throw new Error("no box");
  expect(fold.y).toBeGreaterThanOrEqual(gear.y + gear.height);
  await page.getByTestId("model-fold").locator("summary").first().click();
  await expect(page.getByTestId("model-placeholder")).toBeVisible();
  // The one button is reachable by keyboard.
  await page.getByTestId("pick-folder").focus();
  await expect(page.getByTestId("pick-folder")).toBeFocused();
});

test("loading the page at #model opens the viewer", async ({ page }) => {
  await page.goto(`${MODEL_PAGE}#model`);
  await expect(page.getByTestId("model-placeholder")).toBeVisible();
});

test("the looks page's link opens the viewer", async ({ page }) => {
  await page.goto(`${MODEL_PAGE}/looks`);
  await page.getByRole("link", { name: "open it here" }).click();
  await expect(page).toHaveURL(new RegExp(`${MODEL_PAGE}#model$`));
  await expect(page.getByTestId("model-placeholder")).toBeVisible();
});
