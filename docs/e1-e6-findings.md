
### E1

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| dem 200 | v2x pen=1 | 2.89±0.89 | -0±6 | 0.22±0.06 | 194±38 | -7.9±1.9 | 0.06±0.08 | hurts |
| dem 200 | v2x-adaptive pen=1 | 3.38±0.79 | -1±5 | 0.24±0.06 | 205±35 | -8.8±2.1 | 0.21±0.11 | hurts |

### E2

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| dem 200 | pen=0.25 | 0.85±0.46 | -0±1 | 0.06±0.03 | 17±13 | -1.1±1.4 | 0.08±0.08 | hurts |
| dem 200 | pen=0.5 | 1.51±0.54 | -2±4 | 0.13±0.04 | 59±21 | -1.8±1.7 | 0.06±0.08 | hurts |
| dem 200 | pen=0.75 | 1.96±0.74 | 0±4 | 0.15±0.05 | 113±26 | -4.6±1.9 | 0.16±0.10 | hurts |
| dem 200 | pen=1 | 2.84±0.90 | -0±6 | 0.21±0.06 | 192±38 | -8.0±1.9 | 0.05±0.09 | hurts |

### E3

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| ch {"latency":0,"jitter":0,"lossRate":0} | v2x pen=1 vs baseline | 3.33±1.59 | -3±8 | 0.25±0.11 | 190±61 | -6.8±3.9 | 0.20±0.18 | hurts |
| ch {} | v2x pen=1 vs baseline | 3.42±2.17 | -1±9 | 0.26±0.14 | 202±84 | -7.6±4.2 | 0.03±0.12 | hurts |
| ch {"lossRate":0.3} | v2x pen=1 vs baseline | 3.09±1.55 | 2±8 | 0.41±0.11 | 193±71 | -5.6±3.8 | 0.13±0.16 | hurts |
| ch {"latency":0.5,"jitter":0.2} | v2x pen=1 vs baseline | 6.90±1.47 | -6±7 | 0.41±0.10 | 144±55 | 1.0±3.3 | 0.03±0.12 | hurts |
| ch {"range":80} | v2x pen=1 vs baseline | 1.88±1.42 | -1±10 | 0.19±0.09 | 136±66 | -4.4±3.7 | 0.17±0.17 | hurts |

### E4

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| dem 50 | v2x pen=1 | 1.37±0.33 | -0±0 | 0.19±0.04 | 5±3 | 0.1±0.6 | 0.00±0.00 | hurts |
| dem 100 | v2x pen=1 | 1.98±0.49 | -0±4 | 0.21±0.05 | 24±7 | -1.4±1.6 | 0.00±0.00 | hurts |
| dem 150 | v2x pen=1 | 1.75±0.46 | -2±3 | 0.14±0.05 | 65±17 | -3.0±2.1 | 0.13±0.16 | hurts |
| dem 200 | v2x pen=1 | 3.42±2.17 | -1±9 | 0.26±0.14 | 202±84 | -7.6±4.2 | 0.03±0.12 | hurts |
| dem 250 | v2x pen=1 | 3.74±6.34 | 6±13 | 0.25±0.25 | 327±348 | -15.4±4.7 | 0.20±0.18 | neutral |

### E5

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| ch {"occlusion":true} | pen=1 vs pen=0 | 3.28±2.20 | -0±9 | 0.24±0.15 | 196±84 | -8.0±4.3 | 0.00±0.17 | hurts |
| ch {"occlusion":false} | pen=1 vs pen=0 | 12.11±2.58 | -2±10 | 0.73±0.13 | 416±84 | -7.6±4.5 | 0.13±0.23 | hurts |

### E6

| condition | arm | delay s | throughput /h | stops/veh | TTC | PET | coll | verdict (delay) |
|---|---|---|---|---|---|---|---|---|
| em 20/h/approach | v2x (yield only) | 0.31±2.96 | -5±13 | 0.07±0.16 | 161±120 | -9.6±3.9 | 0.20±0.15 | neutral |
| em 20/h/approach | adaptive, no preemption | 0.31±2.66 | -5±14 | 0.05±0.16 | 138±128 | -9.6±3.8 | 0.17±0.14 | neutral |
| em 20/h/approach | adaptive + preemption | 12.24±6.36 | -11±10 | 0.68±0.31 | 451±184 | -12.9±3.8 | 0.10±0.15 | hurts |
