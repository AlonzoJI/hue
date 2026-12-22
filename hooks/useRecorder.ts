import { useState, useRef, useCallback, useEffect } from 'react';

type UseRecorderProps = {
    /** Called with the audio and how long the recording ran, in seconds to one decimal. */
    onRecordingComplete: (blob: Blob, durationSeconds: number) => void;
};

type Session = {
    recorder: MediaRecorder;
    stream: MediaStream;
    context: AudioContext | null;
    analyser: AnalyserNode | null;
    samples: Float32Array<ArrayBuffer> | null;
    startedAt: number | null;
    durationSeconds: number | null;
};

const releaseMicrophone = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

export const useRecorder = ({ onRecordingComplete }: UseRecorderProps) => {
    const [isRecording, setIsRecording] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Each start gets a number. Stop, cancel and unmount move it on, so a microphone that is
    // granted after the person already left (permission prompt still open) is released at once.
    const attemptRef = useRef(0);
    const startingRef = useRef(false);
    const sessionRef = useRef<Session | null>(null);
    // A recorder that was stopped and is still handing over its last audio chunk.
    const stoppingRef = useRef<MediaRecorder | null>(null);
    const onCompleteRef = useRef(onRecordingComplete);
    onCompleteRef.current = onRecordingComplete;

    const finish = useCallback((keepAudio: boolean) => {
        attemptRef.current += 1;
        startingRef.current = false;
        const session = sessionRef.current;
        sessionRef.current = null;
        setIsRecording(false);
        if (!keepAudio && stoppingRef.current) {
            // Back right after Stop: drop the audio that has not been handed over yet.
            stoppingRef.current.ondataavailable = null;
            stoppingRef.current.onstop = null;
            stoppingRef.current = null;
        }
        if (!session) return;

        if (session.startedAt !== null) {
            session.durationSeconds = Math.round((performance.now() - session.startedAt) / 100) / 10;
        }
        if (session.context && session.context.state !== 'closed') session.context.close();
        const { recorder, stream } = session;
        if (!keepAudio) {
            recorder.ondataavailable = null;
            recorder.onstop = null;
        }
        if (recorder.state !== 'inactive') {
            // When keeping the audio, onstop releases the microphone after the last chunk arrives.
            if (keepAudio) stoppingRef.current = recorder;
            recorder.stop();
            if (!keepAudio) releaseMicrophone(stream);
        } else {
            releaseMicrophone(stream);
        }
    }, []);

    const startRecording = useCallback(async () => {
        if (startingRef.current || sessionRef.current) return;
        startingRef.current = true;
        const attempt = ++attemptRef.current;
        setError(null);

        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            if (attempt === attemptRef.current) {
                startingRef.current = false;
                console.error("Error starting recording:", err);
                setError("Microphone access was denied. Please allow microphone access in your browser settings.");
            }
            return;
        }

        if (attempt !== attemptRef.current) {
            releaseMicrophone(stream);
            return;
        }
        startingRef.current = false;

        try {
            const recorder = new MediaRecorder(stream);
            const chunks: Blob[] = [];
            const session: Session = { recorder, stream, context: null, analyser: null, samples: null, startedAt: null, durationSeconds: null };
            sessionRef.current = session;

            recorder.ondataavailable = (event) => {
                if (event.data.size > 0) chunks.push(event.data);
            };
            recorder.onstop = () => {
                if (stoppingRef.current === recorder) stoppingRef.current = null;
                releaseMicrophone(stream);
                if (chunks.length === 0) {
                    // Stopped before any audio arrived. Say so, so the screen can offer another try.
                    setError("Nothing was recorded. Please try again.");
                    return;
                }
                // Safari records audio/mp4, Chrome and Firefox record webm or ogg.
                const mimeType = recorder.mimeType || chunks[0].type || 'audio/webm';
                onCompleteRef.current(new Blob(chunks, { type: mimeType }), session.durationSeconds ?? 0);
            };

            const context = new (window.AudioContext || (window as any).webkitAudioContext)();
            session.context = context;
            // The analyser only listens. The screen reads it when it draws, so React does not re-render per frame.
            const analyser = context.createAnalyser();
            analyser.fftSize = 1024;
            session.analyser = analyser;
            session.samples = new Float32Array(analyser.fftSize);
            context.createMediaStreamSource(stream).connect(analyser);
            // Some browsers start the context suspended until it is resumed.
            if (context.state === 'suspended') context.resume().catch(() => {});

            recorder.start();
            session.startedAt = performance.now();
            setIsRecording(true);
        } catch (err) {
            console.error("Error starting recording:", err);
            finish(false);
            releaseMicrophone(stream);
            setError("Recording could not start in this browser.");
        }
    }, [finish]);

    /** The microphone level right now as RMS from 0 to 1. 0 when nothing is recording. */
    const readLevel = useCallback(() => {
        const session = sessionRef.current;
        if (!session?.analyser || !session.samples || session.context?.state !== 'running') return 0;
        session.analyser.getFloatTimeDomainData(session.samples);
        let sumSquares = 0;
        for (const sample of session.samples) sumSquares += sample * sample;
        return Math.min(1, Math.sqrt(sumSquares / session.samples.length));
    }, []);

    /** Seconds since the recording started, measured the same way as the saved duration. */
    const readElapsedSeconds = useCallback(() => {
        const startedAt = sessionRef.current?.startedAt;
        return startedAt == null ? 0 : (performance.now() - startedAt) / 1000;
    }, []);

    /** Ends the recording and sends the audio on for scoring. */
    const stopRecording = useCallback(() => finish(true), [finish]);

    /** Ends the recording and throws the audio away. */
    const cancelRecording = useCallback(() => finish(false), [finish]);

    // Leaving the screen any other way also throws the audio away and frees the microphone.
    useEffect(() => () => finish(false), [finish]);

    return { isRecording, startRecording, stopRecording, cancelRecording, error, readLevel, readElapsedSeconds };
};
