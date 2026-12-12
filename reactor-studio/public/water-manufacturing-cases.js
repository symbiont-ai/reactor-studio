// Equipment specifications and application evidence have different sources.
// All numerical trajectories are supplied by the illustrative teaching model.
export const manufacturingCases = {
  distek: {
    device: 'Distek BIOne 1250 · 2 L glass',
    product: 'Recombinant reference protein',
    mode: 'Fed-batch',
    intro: 'Mammalian cells make a protein and release it into the liquid. In this example, a lab wants a reference protein it can use to check an assay. Medium enters during the run and the product accumulates in the glass vessel.',
    inputs: 'Producer cells and nutrient medium',
    destination: 'At harvest, the batch goes to a receiving vessel. Cell removal and protein purification follow downstream.',
    evidence: 'Distek and NC State BTEC reported recombinant protein production in a BIOne single-use vessel and compared it with a conventional glass control. The reference protein, this 2 L glass configuration and the batch curves are the teaching example.',
    sources: [
      {title: 'Distek glass vessel specifications', url: 'https://www.distekinc.com/products/bione-autoclavable-bioreactor/'},
      {title: 'Distek and BTEC protein-production study', url: 'https://www.americanpharmaceuticalreview.com/Featured-Articles/337339-The-BIOne-Benchtop-Single-Use-Bioreactor-System-For-Mammalian-Cell-Growth-And-Recombinant-Protein-Production-As-A-Robust-Model-For-Bioprocess-Development/'}
    ]
  },
  cytiva: {
    device: 'Cytiva Xcellerex XDR-10 · 10 L bag system',
    product: 'Monoclonal antibody',
    mode: 'Perfusion',
    intro: 'Mammalian cells release an antibody into the liquid. A filter sends most cells back to the reactor while liquid carrying antibody flows into the harvest bag. Fresh medium enters the reactor to replace the liquid that leaves.',
    inputs: 'Antibody-producing cells and fresh medium',
    destination: 'Antibody-containing liquid collects throughout perfusion. The harvest still requires purification and quality testing.',
    evidence: 'A published XDR-10 study used Chinese hamster ovary (CHO) cells to produce a monoclonal antibody with external cell retention. The demo adds a schematic retention loop to the XDR-10 profile and uses illustrative flow and assay data.',
    sources: [
      {title: 'XDR-10 equipment data sheet', url: 'https://cdn.cytivalifesciences.com/api/public/content/0rpHlWejgEqa75A-ZPOIiA-pdf#page=4'},
      {title: 'XDR-10 antibody perfusion study', url: 'https://cdn.cytivalifesciences.com/api/public/content/digi-28961-original#page=2'}
    ]
  }
};
