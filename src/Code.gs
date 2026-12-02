/** Punto de entrada de la web app. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Vida Sana')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Incluye otro archivo HTML dentro de la plantilla. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
