const vscode = require("vscode");
const { processFile, pruneModule, removeDeletedImport } = require("./core");

const openDocument = (file) => vscode.workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === file && !d.isClosed);
const isDirty = (file) => Boolean(openDocument(file)?.isDirty);
const dirtyText = (file) => (isDirty(file) ? openDocument(file).getText() : undefined);

function notify(messages, target) {
  vscode.window
    .showInformationMessage(`Odoo: ${messages.join(" | ")}`, "Ver archivo")
    .then((choice) => choice && vscode.window.showTextDocument(vscode.Uri.file(target)));
}

function run(document, manual) {
  const config = vscode.workspace.getConfiguration("odooAutoAccess", document.uri);
  if (!manual && !config.get("enabled")) return;
  const file = document.uri.fsPath;
  const messages = [];
  let target;
  try {
    const result = processFile(file, document.getText(), {
      group: config.get("group"),
      modelPermissions: config.get("modelPermissions"),
      transientPermissions: config.get("transientPermissions"),
      addImports: config.get("addImports"),
    }, isDirty);
    if (result) {
      target = result.target;
      if (result.added.length) messages.push(`permisos agregados para ${result.added.join(", ")}`);
      if (result.imports.length) messages.push(`import agregado: ${result.imports.join(", ")}`);
    }
    const pruned = config.get("removeDeleted") ? pruneModule(file, isDirty, dirtyText) : null;
    if (pruned) {
      target = target || pruned.target;
      messages.push(`permisos quitados: ${pruned.removed.join(", ")}`);
    }
  } catch (error) {
    vscode.window.showWarningMessage(`Odoo Auto Access: ${error.message}`);
  }
  if (messages.length) notify(messages, target);
  else if (manual) vscode.window.showInformationMessage("Odoo: no hay nada pendiente en este archivo");
}

function onDelete(event) {
  const imports = new Set();
  const permissions = new Set();
  let target;
  const attempt = (action) => {
    try {
      return action();
    } catch (error) {
      vscode.window.showWarningMessage(`Odoo Auto Access: ${error.message}`);
      return null;
    }
  };
  for (const uri of event.files) {
    const config = vscode.workspace.getConfiguration("odooAutoAccess", uri);
    if (uri.scheme !== "file" || !config.get("enabled") || !config.get("removeDeleted")) continue;
    const unlinked = attempt(() => removeDeletedImport(uri.fsPath, isDirty));
    if (unlinked) {
      imports.add(unlinked.name);
      target = target || unlinked.target;
    }
    const pruned = attempt(() => pruneModule(uri.fsPath, isDirty, dirtyText));
    if (pruned) {
      pruned.removed.forEach((id) => permissions.add(id));
      target = target || pruned.target;
    }
  }
  const messages = [];
  if (imports.size) messages.push(`import quitado: ${[...imports].join(", ")}`);
  if (permissions.size) messages.push(`permisos quitados: ${[...permissions].join(", ")}`);
  if (messages.length) notify(messages, target);
}

function activate(context) {
  const pending = new Set();
  context.subscriptions.push(
    vscode.workspace.onWillSaveTextDocument((event) => {
      const key = event.document.uri.toString();
      if (event.reason === vscode.TextDocumentSaveReason.Manual) pending.add(key);
      else pending.delete(key);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      const manual = pending.delete(document.uri.toString());
      if (manual && document.uri.scheme === "file" && document.languageId === "python") run(document, false);
    }),
    vscode.workspace.onDidDeleteFiles(onDelete),
    vscode.commands.registerCommand("odooAutoAccess.generate", () => {
      const editor = vscode.window.activeTextEditor;
      if (editor && editor.document.languageId === "python") run(editor.document, true);
    })
  );
}

module.exports = { activate, deactivate() {} };
