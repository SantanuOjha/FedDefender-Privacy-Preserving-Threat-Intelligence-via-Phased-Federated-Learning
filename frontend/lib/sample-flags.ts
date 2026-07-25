/**
 * Sample flagged-flow data for the SHAP diagnostic drawer.
 *
 * ponytail: static fixtures, NOT live data — the backend has no SHAP endpoint
 * yet (requirements.txt marks `shap` as a Phase-3 append). Feature names are real
 * CICIDS2017 columns and `shap` values follow the SHAP sign convention:
 *   shap > 0  pushes the prediction toward "malicious"
 *   shap < 0  pushes it toward "benign"
 * Upgrade path: replace SAMPLE_FLAGGED_LOGS with a fetch to GET /api/explain
 * returning this exact shape; XaiDrawer needs no other change.
 */

export interface ShapFeature {
  feature: string;
  value: string;
  /** Signed SHAP contribution; magnitude = influence on the decision. */
  shap: number;
}

export interface FlaggedLog {
  id: string;
  timestamp: string;
  srcIp: string;
  dstPort: number;
  attackType: string;
  prediction: "malicious" | "benign";
  /** Model confidence in [0, 1]. */
  confidence: number;
  attributions: ShapFeature[];
}

export const SAMPLE_FLAGGED_LOGS: FlaggedLog[] = [
  {
    id: "flow-8f31",
    timestamp: "2026-07-25 09:14:22",
    srcIp: "172.16.0.5",
    dstPort: 80,
    attackType: "DDoS",
    prediction: "malicious",
    confidence: 0.987,
    attributions: [
      { feature: "Flow Bytes/s", value: "4.1M", shap: 0.41 },
      { feature: "Flow Packets/s", value: "9820", shap: 0.28 },
      { feature: "Fwd Packet Length Mean", value: "1460", shap: 0.19 },
      { feature: "Flow IAT Mean", value: "0.11ms", shap: 0.16 },
      { feature: "Destination Port", value: "80", shap: 0.07 },
      { feature: "Init Win Bytes Fwd", value: "8192", shap: -0.05 },
      { feature: "Flow Duration", value: "120ms", shap: -0.12 },
    ],
  },
  {
    id: "flow-2a7c",
    timestamp: "2026-07-25 09:15:03",
    srcIp: "192.168.10.14",
    dstPort: 22,
    attackType: "SSH-Patator",
    prediction: "malicious",
    confidence: 0.914,
    attributions: [
      { feature: "Total Fwd Packets", value: "6", shap: 0.33 },
      { feature: "SYN Flag Count", value: "1", shap: 0.31 },
      { feature: "Destination Port", value: "22", shap: 0.22 },
      { feature: "Fwd Packet Length Std", value: "0", shap: 0.14 },
      { feature: "Flow Duration", value: "38ms", shap: 0.09 },
      { feature: "Bwd Packets/s", value: "26", shap: -0.08 },
      { feature: "Down/Up Ratio", value: "1", shap: -0.15 },
    ],
  },
  {
    id: "flow-c05e",
    timestamp: "2026-07-25 09:16:41",
    srcIp: "10.0.0.23",
    dstPort: 443,
    attackType: "PortScan",
    prediction: "malicious",
    confidence: 0.876,
    attributions: [
      { feature: "Flow Duration", value: "2ms", shap: 0.37 },
      { feature: "Total Fwd Packets", value: "2", shap: 0.29 },
      { feature: "Fwd Packet Length Max", value: "0", shap: 0.21 },
      { feature: "ACK Flag Count", value: "0", shap: 0.12 },
      { feature: "Subflow Fwd Bytes", value: "0", shap: 0.08 },
      { feature: "Init Win Bytes Bwd", value: "-1", shap: -0.06 },
      { feature: "Flow Bytes/s", value: "0", shap: -0.18 },
    ],
  },
  {
    id: "flow-19b8",
    timestamp: "2026-07-25 09:18:07",
    srcIp: "192.168.10.50",
    dstPort: 443,
    attackType: "Benign (low confidence)",
    prediction: "benign",
    confidence: 0.612,
    attributions: [
      { feature: "Flow Duration", value: "4.2s", shap: -0.34 },
      { feature: "Bwd Packet Length Mean", value: "512", shap: -0.27 },
      { feature: "Down/Up Ratio", value: "3", shap: -0.19 },
      { feature: "Total Backward Packets", value: "41", shap: -0.11 },
      { feature: "Flow Packets/s", value: "58", shap: 0.09 },
      { feature: "Fwd PSH Flags", value: "1", shap: 0.14 },
      { feature: "Active Mean", value: "220ms", shap: 0.21 },
    ],
  },
];
