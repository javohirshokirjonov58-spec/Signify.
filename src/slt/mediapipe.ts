import { FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { createEmptyPose } from './features';
import type { Point3D, PosePoint, RawFrame } from './types';

const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export class MediaPipeDetector {
  private handVideo: HandLandmarker | null = null;
  private poseVideo: PoseLandmarker | null = null;
  private handImage: HandLandmarker | null = null;
  private initializedVideo = false;
  private initializedImage = false;

  async initVideo(includePose = true): Promise<void> {
    if (this.initializedVideo && this.handVideo && (!includePose || this.poseVideo)) {
      return;
    }
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    if (!this.handVideo) {
      this.handVideo = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    }
    if (includePose && !this.poseVideo) {
      this.poseVideo = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    }
    this.initializedVideo = true;
  }

  async initImage(): Promise<void> {
    if (this.initializedImage && this.handImage) return;
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    this.handImage = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
      runningMode: 'IMAGE',
      numHands: 2,
    });
    this.initializedImage = true;
  }

  detectVideoFrame(
    video: HTMLVideoElement,
    timestampMs: number,
    includePose = true,
  ): RawFrame {
    const pose: PosePoint[] = createEmptyPose();
    let leftHand: Point3D[] | null = null;
    let rightHand: Point3D[] | null = null;

    if (includePose && this.poseVideo) {
      const poseRes = this.poseVideo.detectForVideo(video, timestampMs);
      const lm = poseRes.landmarks?.[0];
      if (lm && lm.length >= 25) {
        for (let i = 0; i < Math.min(lm.length, 33); i++) {
          pose[i] = {
            x: lm[i].x,
            y: lm[i].y,
            z: lm[i].z ?? 0,
            visibility: lm[i].visibility ?? 0.9,
          };
        }
      }
    }

    if (this.handVideo) {
      const handRes = this.handVideo.detectForVideo(video, timestampMs);
      const hands = handRes.landmarks ?? [];
      const handedness = handRes.handednesses ?? [];
      for (let i = 0; i < hands.length; i++) {
        const pts: Point3D[] = hands[i].map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 }));
        const cat = handedness[i]?.[0]?.categoryName?.toLowerCase() ?? '';
        // MediaPipe camera feed is mirrored in UI; classify Left/Right cleanly
        if (cat.includes('left')) {
          leftHand = pts;
        } else {
          rightHand = pts;
        }
      }
    }

    return { pose, leftHand, rightHand, timestamp: timestampMs };
  }

  async detectImageElement(img: HTMLImageElement | HTMLCanvasElement): Promise<RawFrame> {
    await this.initImage();
    const pose: PosePoint[] = createEmptyPose();
    let leftHand: Point3D[] | null = null;
    let rightHand: Point3D[] | null = null;

    if (this.handImage) {
      const handRes = this.handImage.detect(img);
      const hands = handRes.landmarks ?? [];
      const handedness = handRes.handednesses ?? [];
      for (let i = 0; i < hands.length; i++) {
        const pts: Point3D[] = hands[i].map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 }));
        const cat = handedness[i]?.[0]?.categoryName?.toLowerCase() ?? '';
        if (cat.includes('left')) leftHand = pts;
        else rightHand = pts;
      }
    }

    return { pose, leftHand, rightHand, timestamp: Date.now() };
  }

  dispose(): void {
    this.handVideo?.close();
    this.poseVideo?.close();
    this.handImage?.close();
    this.handVideo = null;
    this.poseVideo = null;
    this.handImage = null;
    this.initializedVideo = false;
    this.initializedImage = false;
  }
}
