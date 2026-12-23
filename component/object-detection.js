"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Webcam from "react-webcam";
import { load as loadCocoSsd } from "@tensorflow-models/coco-ssd";
// Registers the WebGL and CPU backends that COCO-SSD runs on.
import "@tensorflow/tfjs";
import { describe } from "@/utils/describe";
import { renderPredictions } from "@/utils/render-predictions";

const MIN_SCORE = 0.6;

const CAMERA_MESSAGES = {
  NotAllowedError:
    "Camera access was blocked. Allow it in your browser's site settings, then reload.",
  NotFoundError: "No camera was found on this device.",
  NotReadableError:
    "The camera is already in use by another app. Close it and reload.",
};

// Groups predictions by class with a count, most confident first.
function summarise(predictions) {
  const byClass = new Map();
  for (const { class: label, score } of predictions) {
    const entry = byClass.get(label) ?? { label, count: 0, score: 0 };
    entry.count += 1;
    entry.score = Math.max(entry.score, score);
    byClass.set(label, entry);
  }
  return [...byClass.values()].sort((a, b) => b.score - a.score);
}

// Order-independent, so the headline only changes when what is in view does.
const fingerprint = (summary) =>
  summary.map((s) => `${s.label}:${s.count}`).sort().join("|");

// A drawn desk with the same boxes the camera view gets.
const DeskExample = () => (
  <svg viewBox="0 0 420 200" className="min-h-0 w-full max-w-lg shrink" aria-hidden="true">
    <path d="M10 184h400" stroke="#4b5040" strokeWidth="4" strokeLinecap="round" />
    <rect x="58" y="70" width="152" height="96" rx="8" fill="#7d8570" />
    <rect x="67" y="79" width="134" height="78" rx="3" fill="#30352a" />
    <path d="M40 170h188l8 12H32z" fill="#a3ab95" />
    <path d="M296 120h54v46a16 16 0 0 1-16 16h-22a16 16 0 0 1-16-16z" fill="#e8e9e1" />
    <path d="M350 132h8a13 13 0 0 1 0 26h-8" fill="none" stroke="#e8e9e1" strokeWidth="8" />
    <g fill="none" stroke="#ffb000" strokeWidth="3">
      <rect x="24" y="58" width="220" height="130" rx="8" />
      <rect x="284" y="108" width="98" height="80" rx="8" />
    </g>
    <g fill="#ffb000">
      <rect x="24" y="26" width="76" height="26" rx="13" />
      <rect x="284" y="76" width="54" height="26" rx="13" />
    </g>
    <g fill="#1c1400" fontSize="15" fontWeight="600">
      <text x="38" y="44">laptop</text>
      <text x="298" y="94">cup</text>
    </g>
  </svg>
);

const ObjectDetection = () => {
  const webcamRef = useRef(null);
  const canvasRef = useRef(null);
  const modelRef = useRef(null);

  const [modelStatus, setModelStatus] = useState("loading");
  // The camera only starts when asked, so nobody meets a permission prompt cold.
  const [started, setStarted] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(16 / 9);
  const [paused, setPaused] = useState(false);
  const [detected, setDetected] = useState([]);
  const [fps, setFps] = useState(0);
  // Video inputs, known once camera permission is granted (labels are hidden
  // before that). The switch button only appears when there is more than one.
  const [cameras, setCameras] = useState([]);
  const [cameraIndex, setCameraIndex] = useState(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCocoSsd()
      .then((model) => {
        if (cancelled) return;
        modelRef.current = model;
        setModelStatus("ready");
      })
      .catch((error) => {
        console.error("Failed to load COCO-SSD", error);
        if (!cancelled) setModelStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The stage takes the camera's real aspect ratio, so the video fills it with
  // no letterboxing and the canvas overlay covers exactly the same pixels.
  useEffect(() => {
    const video = webcamRef.current?.video;
    if (!cameraReady || !video) return;
    const update = () => {
      if (video.videoWidth && video.videoHeight) {
        setAspectRatio(video.videoWidth / video.videoHeight);
      }
    };
    update();
    video.addEventListener("loadedmetadata", update);
    video.addEventListener("resize", update);
    return () => {
      video.removeEventListener("loadedmetadata", update);
      video.removeEventListener("resize", update);
    };
  }, [cameraReady]);

  // Pausing holds the picture too, so the boxes still match what is shown.
  useEffect(() => {
    const video = webcamRef.current?.video;
    if (!cameraReady || !video) return;
    if (paused) video.pause();
    else video.play().catch(() => {});
  }, [cameraReady, paused]);

  // One detection per animation frame, and the next frame is only requested
  // after the current detection resolves, so inference calls never overlap.
  useEffect(() => {
    if (modelStatus !== "ready" || !started || !cameraReady || paused) return;

    let frameId;
    let stopped = false;
    let frames = 0;
    let windowStart = performance.now();
    let lastFingerprint = "";

    const detectFrame = async () => {
      const video = webcamRef.current?.video;
      const canvas = canvasRef.current;
      if (stopped || !video || !canvas) return;

      // While a camera switch swaps streams, the video can briefly report a
      // zero size; skip those frames rather than sizing the canvas to nothing.
      const hasFrame =
        video.readyState === 4 && video.videoWidth > 0 && video.videoHeight > 0;

      if (hasFrame) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        let predictions;
        try {
          predictions = await modelRef.current.detect(video, undefined, MIN_SCORE);
        } catch (error) {
          // A frame caught mid-switch can fail; keep the loop alive and try
          // the next frame instead of stopping detection for good.
          console.warn("Skipped a frame that could not be read", error);
          if (!stopped) frameId = requestAnimationFrame(detectFrame);
          return;
        }
        if (stopped) return;
        renderPredictions(predictions, canvas.getContext("2d"));

        const summary = summarise(predictions);
        const next = fingerprint(summary);
        if (next !== lastFingerprint) {
          lastFingerprint = next;
          setDetected(summary);
        }

        frames += 1;
        const now = performance.now();
        if (now - windowStart >= 1000) {
          setFps((frames * 1000) / (now - windowStart));
          frames = 0;
          windowStart = now;
        }
      }

      frameId = requestAnimationFrame(detectFrame);
    };

    frameId = requestAnimationFrame(detectFrame);

    return () => {
      stopped = true;
      cancelAnimationFrame(frameId);
    };
  }, [modelStatus, started, cameraReady, paused]);

  const refreshCameras = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    setCameras(devices.filter((device) => device.kind === "videoinput"));
  }, []);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return;
    media.addEventListener("devicechange", refreshCameras);
    return () => media.removeEventListener("devicechange", refreshCameras);
  }, [refreshCameras]);

  const handleUserMedia = useCallback((stream) => {
    setCameraReady(true);
    setSwitching(false);
    // Unplugging the camera, or another app taking it, ends the track. This
    // does not fire when the page itself stops the camera.
    stream?.getVideoTracks()[0]?.addEventListener("ended", () => {
      setCameraError("The camera was disconnected. Plug it back in, then try again.");
    });
    refreshCameras();
  }, [refreshCameras]);

  // Moves to the next camera. The model stays loaded, and the detection loop
  // simply waits for the new stream; the canvas and stage resize themselves
  // when the new video's dimensions arrive.
  const switchCamera = useCallback(() => {
    if (cameras.length < 2) return;
    const activeId = webcamRef.current?.stream
      ?.getVideoTracks()[0]
      ?.getSettings().deviceId;
    const current =
      cameraIndex ?? Math.max(0, cameras.findIndex((camera) => camera.deviceId === activeId));
    setSwitching(true);
    setCameraIndex((current + 1) % cameras.length);
  }, [cameras, cameraIndex]);

  const videoConstraints =
    cameraIndex === null || !cameras[cameraIndex]
      ? { facingMode: "environment" }
      : { deviceId: { exact: cameras[cameraIndex].deviceId } };

  const handleCameraError = useCallback((error) => {
    console.error("Camera failed to start", error);
    const name = error?.name ?? "";
    setCameraError(
      CAMERA_MESSAGES[name] ??
        "The camera could not be started. Check that this page is allowed to use it."
    );
  }, []);

  const fatal =
    modelStatus === "error"
      ? "The detection model could not be downloaded. Check your connection and reload the page."
      : cameraError;

  if (fatal) {
    return (
      <div role="alert" className="max-w-xl pt-8">
        <p className="text-2xl font-semibold">{fatal}</p>
        {modelStatus === "error" ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-11 rounded-full bg-button px-5 font-semibold text-button-ink transition-opacity hover:opacity-85"
          >
            Reload
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setCameraError(null);
              setCameraReady(false);
              // The chosen camera may be the one that is gone.
              setCameraIndex(null);
              setSwitching(false);
              setPaused(false);
              setDetected([]);
            }}
            className="mt-6 min-h-11 rounded-full bg-button px-5 font-semibold text-button-ink transition-opacity hover:opacity-85"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  const running = started && modelStatus === "ready" && cameraReady;
  const seen = describe(detected);

  const turnOff = () => {
    setStarted(false);
    setCameraReady(false);
    setPaused(false);
    setSwitching(false);
    setDetected([]);
    setFps(0);
  };

  let headline = "See what your camera sees";
  if (running) headline = seen ? `I see ${seen}.` : "Nothing I recognise yet.";
  else if (started) {
    headline = modelStatus === "loading" ? "Getting ready" : "Waiting for your camera";
  }

  let hint = "Point it at your desk and it names what it finds. No video leaves your device.";
  if (running && !seen) hint = "Try a person, a cup or a phone.";
  else if (running) hint = paused ? "Paused on the last frame checked." : "";
  else if (started) {
    hint =
      modelStatus === "loading"
        ? "Downloading the detection model. Later visits start faster."
        : "Your browser should be asking for permission.";
  }

  const quiet =
    "min-h-11 rounded-full px-5 font-semibold ring-1 ring-inset ring-current/30 transition-colors hover:bg-ink/10 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div>
      {/* Space for two lines, so the camera does not jump as objects come and go. */}
      <div className="mb-6 flex min-h-32 flex-col justify-end sm:min-h-40">
        <h1
          aria-live="polite"
          className="max-w-4xl text-balance text-4xl font-semibold leading-tight tracking-tight sm:text-5xl sm:leading-tight"
        >
          {headline}
        </h1>
        <p className="mt-2 min-h-7 text-lg text-muted">{hint}</p>
      </div>

      <div
        className="relative mx-auto max-h-[68dvh] w-full overflow-hidden rounded-3xl bg-[#22251d]"
        style={{ aspectRatio, maxWidth: `calc(68dvh * ${aspectRatio})` }}
      >
        {started ? (
          <>
            <Webcam
              ref={webcamRef}
              className="absolute inset-0 h-full w-full object-cover"
              muted
              audio={false}
              videoConstraints={videoConstraints}
              onUserMedia={handleUserMedia}
              onUserMediaError={handleCameraError}
            />
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            />
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-4 sm:gap-8">
            <DeskExample />
            <button
              type="button"
              onClick={() => setStarted(true)}
              className="min-h-12 shrink-0 rounded-full bg-signal px-8 text-lg sm:min-h-14 font-semibold text-[#1c1400] transition-colors hover:bg-[#ffc340]"
            >
              Start camera
            </button>
          </div>
        )}
      </div>

      {started && (
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            disabled={!running}
            className="min-h-11 rounded-full bg-button px-5 font-semibold text-button-ink transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {paused ? "Resume" : "Pause"}
          </button>
          {cameras.length > 1 && (
            <button type="button" onClick={switchCamera} disabled={!running || switching} className={quiet}>
              {switching ? "Switching" : "Switch camera"}
            </button>
          )}
          <button type="button" onClick={turnOff} className={quiet}>
            Turn off
          </button>
        </div>
      )}

      <details className="mt-10 max-w-2xl">
        <summary className="cursor-pointer py-2 font-semibold">How it works</summary>
        <p className="mt-1 leading-relaxed text-muted">
          A model called COCO-SSD runs in your browser through TensorFlow.js and
          checks one frame after another for 80 everyday objects. It shows the
          ones it is at least {Math.round(MIN_SCORE * 100)}% sure about.
          {running && !paused && fps > 0
            ? ` Right now it checks about ${fps < 10 ? fps.toFixed(1) : Math.round(fps)} frames a second.`
            : ""}
        </p>
      </details>
    </div>
  );
};

export default ObjectDetection;
