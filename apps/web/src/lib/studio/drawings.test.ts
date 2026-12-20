import { describe, expect, it } from 'vitest';
import { type Content, emptyElectrical, emptyParts } from './content';
import { layoutPlan, singleLineDiagram } from './drawings';

describe('single-line diagram', () => {
  it('grid-tied: two MPPTs, no battery', () => {
    const svg = singleLineDiagram({
      panelLabel: 'Test TP-600 (600 W)',
      inverters: [{ label: 'Test TI-5', acKw: 5, type: 'grid_tied' }],
      strings: [
        { inverter: 0, mppt: 0, panelsInSeries: 5, parallel: 1, fuseA: null },
        { inverter: 0, mppt: 1, panelsInSeries: 4, parallel: 1, fuseA: null },
      ],
      battery: null,
    });
    expect(svg).toContain('MPPT 1: 1 × 5 panels');
    expect(svg).toContain('DC isolator');
    expect(svg).toContain('Utility grid');
    expect(svg).not.toContain('Battery');
    expect(svg).toMatchSnapshot();
  });

  it('hybrid: battery on the hybrid inverter, fused strings', () => {
    const svg = singleLineDiagram({
      panelLabel: 'Test TP-600 (600 W)',
      inverters: [{ label: 'Test TH-8 <hybrid>', acKw: 8, type: 'hybrid' }],
      strings: [{ inverter: 0, mppt: 0, panelsInSeries: 4, parallel: 3, fuseA: 25 }],
      battery: { label: 'Test B-10' },
    });
    expect(svg).toContain('String fuses 25 A');
    expect(svg).toContain('Battery');
    expect(svg).toContain('Test TH-8 &lt;hybrid&gt;');
    expect(svg).toMatchSnapshot();
  });
});

describe('layout plan', () => {
  it('draws planes with edge lengths and numbered panels', () => {
    const c: Content = {
      roofPlanes: [
        {
          id: 'p1',
          name: 'South',
          polygon: [
            { x: -8, y: 0 },
            { x: 0, y: 0 },
            { x: 0, y: 4.7 },
            { x: -8, y: 4.7 },
          ],
          pitchDeg: 20,
          azimuthDeg: 180,
          setbacks: { edgeM: 0.4, ridgeM: 0.6 },
          orientation: 'landscape',
          source: 'manual',
        },
      ],
      obstructions: [
        {
          id: 'o',
          kind: 'obstruction',
          label: 'Tank',
          polygon: [
            { x: 1, y: 1 },
            { x: 2, y: 1 },
            { x: 2, y: 2 },
          ],
          heightM: 2,
        },
      ],
      panelModelId: null,
      panels: [
        { planeId: 'p1', x: -6, y: 1.5, orientation: 'landscape' },
        { planeId: 'p1', x: -3, y: 1.5, orientation: 'landscape' },
      ],
      gapM: 0.02,
      electrical: emptyElectrical(),
      parts: emptyParts(),
    };
    const svg = layoutPlan(c, { widthM: 1.134, heightM: 2.382, watts: 600 });
    expect(svg).toContain('8.00 m');
    expect(svg).toContain('4.70 m');
    expect(svg).toContain('South: 20°, facing 180°');
    expect(svg).toContain('Tank 2 m');
    expect(svg).toContain('>2</text>');
    expect(svg).toMatchSnapshot();
  });
});
