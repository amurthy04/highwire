# Tillicum production ledger

All seven task records completed with exit status 0. There were five submissions, including one three-task array. Each task used one H200 in the normal queue. The first row includes the original Midtown calculation. The other jobs compute different data.

| ID | Work | GPU seconds | Estimated USD |
|---|---|---:|---:|
| 643547 | Original Midtown visibility and irradiance | 8 | 0.00200 |
| 643615 | Eleven new lighting regions | 92 | 0.02300 |
| 643627 | Two-scale contact visibility for the suit | 6 | 0.00150 |
| 643716_0 | Multi-bounce transport, group 1 | 14 | 0.00350 |
| 643716_1 | Multi-bounce transport, group 2 | 14 | 0.00350 |
| 643716_2 | Multi-bounce transport, group 3 | 13 | 0.00325 |
| 643739 | Stone and masonry aperture | 5 | 0.00125 |
| **Total** | | **152** | **0.03800** |

The estimate uses elapsed allocation time from the [Slurm ledger](ledger.txt) and the [UW Tillicum rate](https://hyak.uw.edu/docs/systems/tillicum/scheduling-jobs/) of $0.90 per normal H200 hour. The final account reading was $186.68 used out of $250, leaving $63.32 across projects. The account total includes other work and may lag. The calculator is an estimate pending posted billing. The queue was empty at the last check and the Terminal connection was closed.

## Checks

The original raw Midtown file had SHA-256 `492e89d79a79d34c2e1048ac8db2fbda83cff2f933b1a3676fb17f4723fbb12e` on the cloud host. The packaged [Midtown conversion report](../../public/city/midtown-bake.json) records the transformation into runtime fields. There was no second submission of that calculation.

- The [regional reports](../regional-bakes.json) and [atlas](../../src/city/atlas.json) record the lighting grids. The renderer streams compressed data on demand.
- The suit bake traced 4,096 directions per vertex over 58,059 vertices at two distances. Sixteen independently evaluated reference vertices agreed. The runtime verifies vertex ordering before applying this file.
- The [scattering validation](../scatter.json) records a second, separate calculation using the same surveyed inputs, with 32 independent CPU comparisons per region. All 384 code comparisons matched.
- The [surface relief validation](../facets.json) covers 21,233,664 samples. All 512 spot checks matched on CPU.
- Input hashes refer to the compute staging files. Logs, receipts and validators are included. Large temporary survey rasters and raw scratch files are unnecessary for play and omitted from the Mac package.
