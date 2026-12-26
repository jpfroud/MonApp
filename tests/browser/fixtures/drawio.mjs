export const drawioPage = cells => '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + cells + '</root></mxGraphModel>';

export const groupedDrawioFixture = drawioPage(`
  <mxCell id="outer" style="group" vertex="1" connectable="0" parent="1">
    <mxGeometry x="120" y="80" width="270" height="110" as="geometry"/>
  </mxCell>
  <mxCell id="inner" style="group" vertex="1" connectable="0" parent="outer">
    <mxGeometry x="-10" y="30" width="126" height="70" as="geometry"/>
  </mxCell>
  <mxCell id="a" value="Forme A" vertex="1" parent="inner">
    <mxGeometry x="12" y="6" width="40" height="24" as="geometry"/>
  </mxCell>
  <mxCell id="b" value="Forme B" style="ellipse;" vertex="1" parent="inner">
    <mxGeometry x="72" y="40" width="40" height="24" as="geometry"/>
  </mxCell>
  <mxCell id="inside" value="Lien interne" edge="1" parent="inner" source="a" target="b">
    <mxGeometry relative="1" as="geometry"/>
  </mxCell>
  <mxCell id="c" value="Forme C" vertex="1" parent="outer">
    <mxGeometry x="220" y="10" width="40" height="24" as="geometry"/>
  </mxCell>
  <mxCell id="simple" style="group" vertex="1" connectable="0" parent="1">
    <mxGeometry x="400" y="100" width="130" height="55" as="geometry"/>
  </mxCell>
  <mxCell id="d" value="Forme D" vertex="1" parent="simple">
    <mxGeometry x="10" y="10" width="40" height="24" as="geometry"/>
  </mxCell>
  <mxCell id="e" value="Forme E" vertex="1" parent="simple">
    <mxGeometry x="65" y="20" width="40" height="24" as="geometry"/>
  </mxCell>
  <mxCell id="across" value="Lien entre groupes" edge="1" parent="1" source="a" target="d">
    <mxGeometry relative="1" as="geometry"/>
  </mxCell>`);

export const cyclicDrawioFixture = drawioPage(`
      <mxCell id="left" style="group" vertex="1" parent="right"><mxGeometry width="60" height="24" as="geometry"/></mxCell>
      <mxCell id="right" style="group" vertex="1" parent="left"><mxGeometry width="60" height="24" as="geometry"/></mxCell>`);

export const drawioDocumentationUrl = 'https://guide.example.test/drawio';
export const linkedGroupedDrawioFixture = groupedDrawioFixture.replace(
  /<mxCell id="a" value="Forme A" vertex="1" parent="inner">([\s\S]*?)<\/mxCell>/u,
  (_, geometry) => `<UserObject id="a" label="Forme A" link="${drawioDocumentationUrl}" linkTarget="_blank">`
    + `<mxCell vertex="1" parent="inner">${geometry}</mxCell></UserObject>`,
);

export const groupedBatchDrawioFixture = '<mxfile>'
  + '<diagram name="Circuit groupé">' + linkedGroupedDrawioFixture + '</diagram>'
  + '<diagram name="Annexe Draw.io">' + drawioPage(`
    <mxCell id="appendix" value="Objet de la seconde page" vertex="1" parent="1">
      <mxGeometry x="20" y="30" width="240" height="70" as="geometry"/>
    </mxCell>`)
  + '</diagram></mxfile>';
