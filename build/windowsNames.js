const escapeXml = (value) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Must agree with PROGID_PREFIX in installer.nsh and src/telephony/productNames.ts.
exports.getProgIdPrefix = (productFilename) => {
  const prefix = productFilename.replace(/[. ]/g, '');
  if (!prefix) {
    throw new Error(`"${productFilename}" gives an empty ProgID prefix`);
  }
  return prefix;
};

exports.getAssociationsFileName = (productFilename) =>
  `${exports.getProgIdPrefix(productFilename)}DefaultAppAssociations.xml`;

exports.renderDefaultAppAssociations = (
  xml,
  { productName, productFilename }
) => {
  const progIdPrefix = escapeXml(exports.getProgIdPrefix(productFilename));
  const applicationName = escapeXml(productName);

  return xml
    .replace(/ProgId="RocketChat\./g, () => `ProgId="${progIdPrefix}.`)
    .replace(
      /ApplicationName="Rocket\.Chat"/g,
      () => `ApplicationName="${applicationName}"`
    );
};
