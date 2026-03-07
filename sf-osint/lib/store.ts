import { Hypothesis, CameraInfo, RoadSegment, ScannerTranscript, FeedStatus } from "./types";

class Store {
  hypotheses: Map<string, Hypothesis> = new Map();
  cameras: Map<string, CameraInfo> = new Map();
  roads: Map<string, RoadSegment> = new Map();
  transcripts: ScannerTranscript[] = [];
  feedStatus: FeedStatus = {
    cameras: { active: 0, total: 0 },
    fiveEleven: "ok",
    scanner: "offline",
    activeHypotheses: 0,
  };

  getActiveHypotheses(): Hypothesis[] {
    return Array.from(this.hypotheses.values())
      .filter((h) => h.state !== "cleared")
      .sort((a, b) => b.confidence - a.confidence);
  }

  getRecentTranscripts(limit = 20): ScannerTranscript[] {
    return this.transcripts.slice(-limit);
  }

  updateFeedStatus() {
    this.feedStatus.activeHypotheses = this.getActiveHypotheses().length;
    this.feedStatus.cameras.active = Array.from(this.cameras.values()).filter(
      (c) => c.lastFetched && Date.now() - new Date(c.lastFetched).getTime() < 120000
    ).length;
    this.feedStatus.cameras.total = this.cameras.size;
  }
}

// Singleton
export const store = new Store();
