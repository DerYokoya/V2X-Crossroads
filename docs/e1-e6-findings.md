
### E1

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| dem 200 | v2x pen=1 | -1.84±0.66 | 2±5 | 0.05±0.05 | 3±30 | -10.5±1.8 | 0.04±0.06 | -14.4±1.6 | helps |
| dem 200 | v2x-adaptive pen=1 | -1.24±0.71 | 3±5 | 0.09±0.06 | 24±33 | -10.8±2.0 | 0.03±0.07 | -13.6±1.5 | helps |
| dem 200, no peds | v2x pen=1 | -2.53±0.62 | 4±5 | -0.07±0.05 | -10±28 | -10.1±1.8 | 0.06±0.08 | 0.0±0.0 | helps |

### E2

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| dem 200 | pen=0.25 | -0.44±0.52 | 1±2 | 0.03±0.03 | -16±15 | -1.3±1.4 | -0.02±0.03 | -2.9±1.7 | neutral |
| dem 200 | pen=0.5 | -0.76±0.61 | 1±3 | 0.05±0.04 | -11±21 | -3.5±1.5 | 0.01±0.05 | -6.1±1.6 | helps |
| dem 200 | pen=0.75 | -1.05±0.67 | 2±4 | 0.09±0.05 | 4±30 | -7.1±1.7 | 0.03±0.07 | -9.6±1.6 | helps |
| dem 200 | pen=1 | -1.88±0.71 | 2±5 | 0.04±0.05 | 3±30 | -10.4±1.7 | 0.03±0.07 | -13.7±1.8 | helps |

### E3

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| ch {"latency":0,"jitter":0,"lossRate":0} | v2x pen=1 vs baseline | -2.12±1.46 | 2±8 | -0.08±0.10 | -5±54 | -8.9±3.8 | 0.23±0.21 | -16.3±3.0 | helps |
| ch {} | v2x pen=1 vs baseline | -1.50±1.48 | 3±9 | 0.10±0.11 | 14±63 | -10.0±3.7 | 0.10±0.15 | -13.2±2.8 | helps |
| ch {"lossRate":0.3} | v2x pen=1 vs baseline | -1.30±1.19 | 5±9 | 0.34±0.10 | 16±57 | -5.8±3.9 | 0.00±0.10 | -7.7±2.7 | helps |
| ch {"latency":0.5,"jitter":0.2} | v2x pen=1 vs baseline | 2.39±1.56 | -3±4 | 1.55±0.12 | 23±35 | -1.5±2.9 | -0.03±0.07 | -10.7±3.0 | hurts |
| ch {"range":80} | v2x pen=1 vs baseline | -2.14±1.00 | 1±6 | 0.05±0.09 | -20±53 | -9.8±3.8 | 0.13±0.23 | -13.9±2.8 | helps |

### E4

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| dem 50 | v2x pen=1 | 0.14±0.11 | -0±0 | 0.12±0.03 | -1±2 | -0.3±0.6 | 0.00±0.00 | -2.0±1.0 | hurts |
| dem 100 | v2x pen=1 | 0.17±0.28 | -0±4 | 0.11±0.05 | -7±6 | -2.7±1.2 | 0.03±0.07 | -3.8±1.8 | neutral |
| dem 150 | v2x pen=1 | -0.38±0.38 | 0±4 | 0.07±0.06 | -8±15 | -4.0±1.8 | -0.03±0.07 | -8.7±2.0 | neutral |
| dem 200 | v2x pen=1 | -1.50±1.48 | 3±9 | 0.10±0.11 | 14±63 | -10.0±3.7 | 0.10±0.15 | -13.2±2.8 | helps |
| dem 250 | v2x pen=1 | -9.29±6.12 | 18±11 | 0.00±0.26 | -103±373 | -15.1±4.3 | 0.20±0.21 | -23.6±4.7 | helps |

### E5

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| ch {"occlusion":true} | pen=1 vs pen=0 | -1.56±1.54 | 4±8 | 0.08±0.11 | 14±63 | -11.0±3.5 | 0.10±0.15 | -11.7±3.6 | helps |
| ch {"occlusion":false} | pen=1 vs pen=0 | -1.89±1.23 | 2±7 | 0.06±0.09 | -4±58 | -10.6±3.3 | 0.00±0.10 | -14.7±2.7 | helps |

### E6

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | ped | verdict (delay) |
|---|---|---|---|---|---|---|---|---|---|
| em 20/h/approach | v2x (yield only) | -4.65±2.03 | 2±8 | -0.02±0.11 | -28±72 | -10.6±3.0 | 0.03±0.12 | -18.3±2.8 | helps |
| em 20/h/approach | adaptive, no preemption | -5.42±2.15 | -2±12 | -0.04±0.14 | -60±98 | -9.0±3.9 | 0.00±0.10 | -18.1±3.6 | helps |
| em 20/h/approach | adaptive + preemption | 2.82±4.14 | -1±12 | 0.38±0.20 | 167±139 | -13.4±3.7 | 0.07±0.17 | -12.6±2.9 | neutral |
