/** Punto de entrada de la web app. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('PulseFlow')
    .setFaviconUrl('https://raw.githubusercontent.com/diegoagor/PulseFlow/main/docs/favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Incluye otro archivo HTML dentro de la plantilla. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
