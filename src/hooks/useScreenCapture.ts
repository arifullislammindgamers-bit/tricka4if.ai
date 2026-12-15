import { useState, useRef, useEffect, useCallback } from 'react';
import { MediaAttachment } from '../types';

export function useScreenCapture(onError: (msg: string) => void) {
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isFrameReady, setIsFrameReady] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const stopScreenShare = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsFrameReady(false);
    setIsScreenSharing(false);
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      stopScreenShare();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      onError('এই ব্রাউজারে লাইভ স্ক্রিন শেয়ারিং সাপোর্টেড নয়।');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' } as MediaTrackConstraints,
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => stopScreenShare();
      }

      streamRef.current = stream;
      setIsFrameReady(false);
      setIsScreenSharing(true);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') return;
      onError('স্ক্রিন শেয়ার চালু করা যায়নি। পারমিশন পরীক্ষা করুন।');
    }
  }, [isScreenSharing, onError, stopScreenShare]);

  useEffect(() => {
    const video = videoRef.current;
    if (!isScreenSharing || !video || !streamRef.current) return;

    video.srcObject = streamRef.current;
    const handleLoadedData = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setIsFrameReady(true);
      }
    };

    video.addEventListener('loadeddata', handleLoadedData);
    video.play().catch(() => {});

    return () => {
      video.removeEventListener('loadeddata', handleLoadedData);
    };
  }, [isScreenSharing]);

  useEffect(() => {
    return () => stopScreenShare();
  }, [stopScreenShare]);

  const captureFrame = useCallback((): MediaAttachment | null => {
    const video = videoRef.current;
    if (!isScreenSharing || !video || video.readyState < 2 || video.videoWidth === 0) {
      return null;
    }

    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;

    return {
      name: `screen-${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.jpg`,
      mimeType: 'image/jpeg',
      size: Math.round((base64.length * 3) / 4),
      base64,
    };
  }, [isScreenSharing]);

  return {
    isScreenSharing,
    isFrameReady,
    videoRef,
    toggleScreenShare,
    stopScreenShare,
    captureFrame,
  };
}
