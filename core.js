const fs = require("fs");
const path = require("path");

const HEADER = "id,name,model_id:id,group_id:id,perm_read,perm_write,perm_create,perm_unlink";
const ACCESS_FILE = "security/ir.model.access.csv";

function findModels(source) {
  const lines = source.split(/\r?\n/);
  const models = [];
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i].match(/^class\s+\w+\s*\(\s*(?:models\.)?(Model|TransientModel)\s*\)\s*:/);
    if (!start) continue;
    const body = [];
    for (let j = i + 1; j < lines.length && !/^(class\b|def\b|async def\b|@)/.test(lines[j]); j++) {
      body.push(lines[j]);
    }
    const text = body.join("\n");
    const name = text.match(/^(?: {4}|\t)_name\s*=\s*(["'])([a-z0-9_.]+)\1/m);
    if (!name) continue;
    const inherit = text.match(/^(?: {4}|\t)_inherit\s*=\s*(\[[^\]]*\]|\([^)]*\)|["'][^"']*["'])/m);
    const parents = inherit ? [...inherit[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]) : [];
    if (parents.includes(name[2])) continue;
    models.push({ name: name[2], transient: start[1] === "TransientModel" });
  }
  return models;
}

function findModuleRoot(file) {
  let dir = path.dirname(file);
  while (true) {
    if (fs.existsSync(path.join(dir, "__manifest__.py"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function xmlId(model) {
  return "model_" + model.replace(/\./g, "_");
}

function hasXmlAccess(root, id) {
  const dir = path.join(root, "security");
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).filter((f) => f.endsWith(".xml")).some((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const records = text.match(/<record\b[^>]*model=["']ir\.model\.access["'][\s\S]*?<\/record>/g) || [];
    return records.some((r) => new RegExp(`ref=["'](?:\\w+\\.)?${id}["']`).test(r));
  });
}

function addToCsv(current, models, options, root) {
  const text = current.trim() ? current : HEADER + "\n";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const rows = text.split(/\r?\n/).filter((l) => l.trim());
  const clean = (v) => v.trim().replace(/^"|"$/g, "");
  const columns = rows[0].replace(/^\uFEFF/, "").split(",").map((c) => clean(c).replace("/", ":"));
  const modelColumn = columns.indexOf("model_id:id");
  if (modelColumn < 0) throw new Error("El CSV no tiene la columna model_id:id");
  const existing = new Set(rows.slice(1).map((r) => clean(r.split(",")[modelColumn] || "").split(".").pop()));
  const added = [];
  const lines = [];
  for (const model of models) {
    const id = xmlId(model.name);
    if (existing.has(id) || hasXmlAccess(root, id)) continue;
    existing.add(id);
    const perms = (model.transient ? options.transientPermissions : options.modelPermissions).split(",");
    const values = {
      "id": `access_${model.name.replace(/\./g, "_")}_user`,
      "name": `${model.name}.user`,
      "model_id:id": id,
      "group_id:id": options.group,
      "perm_read": perms[0],
      "perm_write": perms[1],
      "perm_create": perms[2],
      "perm_unlink": perms[3],
    };
    lines.push(columns.map((c) => values[c] ?? "").join(","));
    added.push(model.name);
  }
  if (!added.length) return { text: current, added };
  const base = /\n$/.test(text) ? text : text + eol;
  return { text: base + lines.join(eol) + eol, added };
}

function addToManifest(text) {
  const active = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  if (/["']security\/ir\.model\.access\.csv["']/.test(active)) return text;
  const entry = `'${ACCESS_FILE}',`;
  const data = text.match(/^([ \t]*)["']data["']\s*:\s*\[/m);
  if (data) {
    const end = data.index + data[0].length;
    const rest = text.slice(end);
    const indent = data[1] + "    ";
    const tail = /^[ \t]*\r?\n/.test(rest) ? rest : `\n${/^\s*\]/.test(rest) ? data[1] : indent}${rest.trimStart()}`;
    return `${text.slice(0, end)}\n${indent}${entry}${tail}`;
  }
  const open = text.match(/^\s*\{/m);
  if (!open) throw new Error("No pude leer el __manifest__.py");
  const end = open.index + open[0].length;
  return `${text.slice(0, end)}\n    'data': [\n        ${entry}\n    ],${text.slice(end)}`;
}

function needsImport(source) {
  return /^class\s+\w+\s*\(\s*(?:(?:models\.)?(?:Model|TransientModel|AbstractModel)|(?:http\.)?Controller)\s*\)\s*:/m.test(source);
}

function hasImport(text, name) {
  const plain = text.replace(/^([ \t]*)#[ \t]*(?=from\s|import\s)/gm, "$1").replace(/#.*$/gm, "");
  if (new RegExp(`^\\s*from\\s+\\.${name}(?:\\.[\\w.]+)?\\s+import\\b`, "m").test(plain)) return true;
  const groups = plain.matchAll(/^\s*from\s+(?:\.|odoo\.addons\.[\w.]+)\s+import\s+(\([^)]*\)|(?:[^\n\\]|\\\r?\n)+)/gm);
  return [...groups].some((g) => g[1].replace(/[()\\]/g, " ").split(",").some((n) => n.trim().split(/\s+/)[0] === name));
}

function addImport(text, name) {
  if (hasImport(text, name)) return text;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const line = `from . import ${name}`;
  if (!text.trim()) return `# -*- coding: utf-8 -*-${eol}${eol}${line}${eol}`;
  const imports = [...text.matchAll(/^(?:from\s+\S+\s+import\s+(?:\([^)]*\)[^\n]*|(?:[^\n\\]|\\\r?\n)+)|import\s+[^\n]+)/gm)];
  const last = imports[imports.length - 1];
  if (last) {
    const end = last.index + last[0].replace(/\r$/, "").length;
    return `${text.slice(0, end)}${eol}${line}${text.slice(end) || eol}`;
  }
  const head = text.match(/^(?:#[^\n]*(?:\n|$))*/)[0];
  const rest = text.slice(head.length).replace(/^(?:[ \t]*\r?\n)+/, "");
  const start = head ? head.replace(/\r?\n$/, "") + eol + eol : "";
  return `${start}${line}${eol}${rest.trim() ? eol + rest : ""}`;
}

function collectImports(file, root) {
  const changes = [];
  let current = file.replace(/\.py$/, "");
  while (current !== root) {
    const name = path.basename(current);
    if (!/^[A-Za-z_]\w*$/.test(name)) return [];
    const init = path.join(path.dirname(current), "__init__.py");
    const before = fs.existsSync(init) ? fs.readFileSync(init, "utf8") : "";
    const after = addImport(before, name);
    if (after !== before) changes.push({ file: init, text: after, name });
    current = path.dirname(current);
  }
  return changes;
}

function processFile(file, source, options, isDirty = () => false) {
  const root = findModuleRoot(file);
  if (!root) return null;
  const parts = path.relative(root, file).split(path.sep);
  if (parts.some((p) => ["tests", "migrations", "upgrades", "static"].includes(p))) return null;
  if (path.basename(file).startsWith("__")) return null;
  const csv = path.join(root, "security", "ir.model.access.csv");
  const changes = [];
  let added = [];
  const models = findModels(source);
  if (models.length) {
    const before = fs.existsSync(csv) ? fs.readFileSync(csv, "utf8") : "";
    const result = addToCsv(before, models, options, root);
    added = result.added;
    if (added.length) {
      changes.push({ file: csv, text: result.text });
      const manifest = path.join(root, "__manifest__.py");
      const manifestBefore = fs.readFileSync(manifest, "utf8");
      const manifestAfter = addToManifest(manifestBefore);
      if (manifestAfter !== manifestBefore) changes.push({ file: manifest, text: manifestAfter });
    }
  }
  const imports = options.addImports && needsImport(source) ? collectImports(file, root) : [];
  changes.push(...imports);
  if (!changes.length) return null;
  const dirty = changes.find((c) => isDirty(c.file));
  if (dirty) throw new Error(`Guarda primero ${path.relative(root, dirty.file)} y vuelve a guardar el modelo`);
  for (const change of changes) {
    fs.mkdirSync(path.dirname(change.file), { recursive: true });
    fs.writeFileSync(change.file, change.text);
  }
  return { added, imports: imports.map((c) => c.name), target: added.length ? csv : imports[0].file };
}

function listPython(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name.startsWith(".") || ["__pycache__", "node_modules"].includes(entry.name) ? [] : listPython(full);
    }
    return entry.name.endsWith(".py") ? [full] : [];
  });
}

function declaredIds(text) {
  const plain = text.replace(/#.*$/gm, "");
  const ids = [];
  for (const match of plain.matchAll(/(?<![\w.])(?:_name|_inherit)\s*(?::[^=\n]+)?=(?!=)\s*(\[[^\]]*\]|\([^)]*\)|[^\n]*)/g)) {
    const names = [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    const leftover = match[1].replace(/(["'])[^"'\n]*\1/g, "").replace(/\b(?:_name|_inherit)\b/g, "").replace(/[\s,;=()[\]]/g, "");
    if (!names.length || leftover) return null;
    ids.push(...names.map(xmlId));
  }
  return ids;
}

function splitRow(row) {
  return (row.match(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g) || []).map((c) => c.replace(/,$/, "").trim().replace(/^"|"$/g, ""));
}

function pruneCsv(text, declared, moduleName) {
  const rows = text.split("\n");
  const columns = splitRow(rows[0].replace(/^\uFEFF/, "").trim()).map((c) => c.replace("/", ":"));
  const column = columns.indexOf("model_id:id");
  if (column < 0 || rows.some((r) => (r.match(/"/g) || []).length % 2)) return { text, removed: [] };
  const removed = [];
  const kept = rows.filter((row, index) => {
    if (!index || !row.trim()) return true;
    const cell = (splitRow(row.trim())[column] || "").match(/^(?:(\w+)\.)?(model_\w+)$/);
    if (!cell || (cell[1] && cell[1] !== moduleName) || declared.has(cell[2])) return true;
    removed.push(cell[2]);
    return false;
  });
  return { text: kept.join("\n"), removed };
}

function pruneModule(file, isDirty = () => false, openText = () => undefined) {
  const root = findModuleRoot(file);
  if (!root) return null;
  const csv = path.join(root, "security", "ir.model.access.csv");
  if (!fs.existsSync(csv)) return null;
  const declared = new Set();
  for (const source of listPython(root)) {
    const ids = declaredIds(openText(source) ?? fs.readFileSync(source, "utf8"));
    if (!ids) return null;
    ids.forEach((id) => declared.add(id));
  }
  const result = pruneCsv(fs.readFileSync(csv, "utf8"), declared, path.basename(root));
  if (!result.removed.length) return null;
  if (isDirty(csv)) throw new Error("Guarda primero ir.model.access.csv y vuelve a guardar");
  fs.writeFileSync(csv, result.text);
  return { removed: [...new Set(result.removed)], target: csv };
}

function removeImport(text, name) {
  const statement = /^from[ \t]+(\.[\w.]*)[ \t]+import[ \t]+(\([^)]*\)[^\n]*|(?:[^\n\\]|\\\r?\n)+)(?:\n|$)/gm;
  const item = `(?<![\\w.]|\\bas )${name}(?!\\w)(?:[ \\t]+as[ \\t]+\\w+)?`;
  return text.replace(statement, (whole, source, body) => {
    if (source === `.${name}` || source.startsWith(`.${name}.`)) return "";
    if (source !== ".") return whole;
    const names = body.replace(/#.*$/gm, "").replace(/[()\\]/g, " ").split(",").map((n) => n.trim().split(/\s+/)[0]).filter(Boolean);
    if (!names.includes(name)) return whole;
    if (names.every((n) => n === name)) return "";
    const patterns = [
      new RegExp(`^[ \\t]*${item}[ \\t]*,?[ \\t]*(?:#[^\\n]*)?\\r?\\n`, "m"),
      new RegExp(`${item}[ \\t]*,[ \\t]*`),
      new RegExp(`,[\\s\\\\]*${item}`),
    ];
    const own = body.startsWith("(") ? patterns : patterns.slice(1);
    const pattern = own.find((p) => p.test(body));
    if (!pattern) return whole;
    const start = whole.indexOf(body);
    return whole.slice(0, start) + body.replace(pattern, "") + whole.slice(start + body.length);
  });
}

function removeDeletedImport(deleted, isDirty = () => false) {
  if (!findModuleRoot(deleted)) return null;
  const name = path.basename(deleted).replace(/\.py$/, "");
  if (!/^[A-Za-z_]\w*$/.test(name) || name.startsWith("__")) return null;
  const dir = path.dirname(deleted);
  if (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(dir, `${name}.py`))) return null;
  const init = path.join(dir, "__init__.py");
  if (!fs.existsSync(init)) return null;
  const before = fs.readFileSync(init, "utf8");
  const after = removeImport(before, name);
  if (after === before) return null;
  if (isDirty(init)) throw new Error(`${init} tiene cambios sin guardar; quita a mano el import de ${name}`);
  fs.writeFileSync(init, after);
  return { name, target: init };
}

module.exports = { removeImport, removeDeletedImport, pruneModule, findModels, addToCsv, addToManifest, addImport, processFile };
