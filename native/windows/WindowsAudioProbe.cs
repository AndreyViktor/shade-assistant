using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace MeetingCopilot.WindowsProbe
{
    internal static class WindowsAudioProbe
    {
        private static readonly CancellationTokenSource Cancellation = new CancellationTokenSource();

        [STAThread]
        private static int Main(string[] args)
        {
            Thread.CurrentThread.CurrentCulture = CultureInfo.InvariantCulture;
            if (args.Length == 1 && args[0] == "--self-test")
            {
                try
                {
                    ProbeSelfTest.Run();
                    Console.WriteLine("self-test: passed");
                    return 0;
                }
                catch (InvalidOperationException error)
                {
                    Console.Error.WriteLine(error.Message);
                    return 1;
                }
            }

            bool capture = args.Length == 4 && args[0] == "--capture";
            bool transcribe = args.Length == 6 && args[0] == "--transcribe" &&
                (args[3] == "pt-BR" || args[3] == "en-US");
            int seconds;
            if ((!capture && !transcribe) ||
                (args[1] != "mic" && args[1] != "system" && args[1] != "both") ||
                !Int32.TryParse(args[2], NumberStyles.None, CultureInfo.InvariantCulture, out seconds) ||
                seconds < 1 || seconds > 60)
            {
                Console.Error.WriteLine("Usage: --self-test | --capture <mic|system|both> <seconds:1-60> <existing-local-directory>");
                Console.Error.WriteLine("       --transcribe <mic|system|both> <seconds:1-60> <pt-BR|en-US> <local-whisper.exe> <local-model.bin>");
                return 2;
            }

            try
            {
                bool useMic = args[1] != "system";
                bool useSystem = args[1] != "mic";
                Action<WasapiCapture, WasapiCapture> processTracks;
                if (transcribe)
                {
                    string executable = WhisperPipe.ResolveLocalFile(args[4], ".exe");
                    string model = WhisperPipe.ResolveLocalFile(args[5], ".bin");
                    string locale = args[3];
                    processTracks = (mic, system) => RecognizeTracks(mic, system, executable, model, locale);
                }
                else
                {
                    string directory = Path.GetFullPath(args[3]);
                    ValidateOutputDirectory(directory, useMic, useSystem);
                    processTracks = (mic, system) => SaveTracks(directory, mic, system);
                }
                Console.CancelKeyPress += CancelCapture;
                try
                {
                    Capture(seconds, useMic, useSystem, processTracks);
                }
                finally
                {
                    Console.CancelKeyPress -= CancelCapture;
                }
                return 0;
            }
            catch (OperationCanceledException)
            {
                Console.Error.WriteLine("capture_cancelled");
                return 130;
            }
            catch (COMException error)
            {
                Console.Error.WriteLine("wasapi_error: 0x{0:X8}", error.ErrorCode);
                return 1;
            }
            catch (NotSupportedException)
            {
                Console.Error.WriteLine("unsupported_device_format");
                return 1;
            }
            catch (WhisperPipeException error)
            {
                Console.Error.WriteLine("recognition_error: {0}", error.Code);
                return 1;
            }
            catch (Exception)
            {
                Console.Error.WriteLine("probe_failed");
                return 1;
            }
        }

        private static void ValidateOutputDirectory(string directory, bool useMic, bool useSystem)
        {
            string root = Path.GetPathRoot(directory);
            if (root.StartsWith(@"\\", StringComparison.Ordinal) ||
                new DriveInfo(root).DriveType != DriveType.Fixed || !Directory.Exists(directory))
                throw new IOException();
            for (var parent = new DirectoryInfo(directory); parent != null; parent = parent.Parent)
            {
                if ((parent.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException();
            }
            if ((useMic && OutputExists(directory, "mic.wav")) ||
                (useSystem && OutputExists(directory, "system.wav")))
                throw new IOException();
        }

        private static bool OutputExists(string directory, string name)
        {
            string path = Path.Combine(directory, name);
            return File.Exists(path) || Directory.Exists(path);
        }

        private static void CancelCapture(object sender, ConsoleCancelEventArgs args)
        {
            args.Cancel = true;
            Cancellation.Cancel();
        }

        private static void CheckCancellation()
        {
            Cancellation.Token.ThrowIfCancellationRequested();
        }

        private static void Capture(int seconds, bool useMic, bool useSystem,
            Action<WasapiCapture, WasapiCapture> processTracks)
        {
            CheckCancellation();
            using (var mic = useMic ? new WasapiCapture(false, seconds) : null)
            using (var system = useSystem ? new WasapiCapture(true, seconds) : null)
            using (var process = Process.GetCurrentProcess())
            {
                CheckCancellation();
                TimeSpan initialCpu = process.TotalProcessorTime;
                var clock = Stopwatch.StartNew();
                if (mic != null)
                    mic.Start();
                if (system != null)
                    system.Start();
                while (clock.Elapsed.TotalSeconds < seconds)
                {
                    CheckCancellation();
                    if (mic != null)
                        mic.Drain();
                    if (system != null)
                        system.Drain();
                    Thread.Sleep(5);
                }
                if (mic != null)
                    mic.Stop();
                if (system != null)
                    system.Stop();
                if (mic != null)
                    mic.DrainStopped(CheckCancellation);
                if (system != null)
                    system.DrainStopped(CheckCancellation);

                process.Refresh();
                double captureMs = clock.Elapsed.TotalMilliseconds;
                double cpuMs = (process.TotalProcessorTime - initialCpu).TotalMilliseconds;
                CheckCancellation();
                // Do not process a partial pair when a requested source never delivered a frame.
                if ((mic != null && mic.Track.Count == 0) || (system != null && system.Track.Count == 0))
                {
                    Console.Error.WriteLine("no_capture_frames");
                    throw new InvalidOperationException();
                }
                // The recognition session takes ownership of PCM and clears
                // it on completion. Preserve the metrics from capture first.
                string micMetrics = CaptureMetrics("mic", mic);
                string systemMetrics = CaptureMetrics("system", system);
                processTracks(mic, system);
                Console.WriteLine("capture_ms={0:F2} cpu_ms={1:F2} peak_working_set_bytes={2}", captureMs, cpuMs,
                    process.PeakWorkingSet64);
                if (micMetrics != null)
                    Console.WriteLine(micMetrics);
                if (systemMetrics != null)
                    Console.WriteLine(systemMetrics);
            }
        }

        private static void SaveTracks(string directory, WasapiCapture mic, WasapiCapture system)
        {
            var created = new List<string>(2);
            try
            {
                if (mic != null)
                    WriteNewTrack(directory, "mic.wav", mic.Track, created);
                if (system != null)
                    WriteNewTrack(directory, "system.wav", system.Track, created);
                CheckCancellation();
            }
            catch
            {
                foreach (string path in created)
                {
                    try
                    {
                        File.Delete(path);
                    }
                    catch (IOException)
                    {
                        Console.Error.WriteLine("output_cleanup_failed");
                    }
                    catch (UnauthorizedAccessException)
                    {
                        Console.Error.WriteLine("output_cleanup_failed");
                    }
                }
                throw;
            }
        }

        private static void RecognizeTracks(WasapiCapture mic, WasapiCapture system, string executable,
            string model, string locale)
        {
            double micMs = 0;
            double systemMs = 0;
            int micChars = 0;
            int systemChars = 0;
            // Capture is stopped and drained. The session joins its workers
            // before returning to the scope that disposes both WASAPI sources.
            using (var session = new ProbeSession((source, track, token) =>
            {
                var clock = Stopwatch.StartNew();
                string result = WhisperPipe.Transcribe(executable, model, locale, track, TimeSpan.FromMinutes(2), token);
                if (source == ProbeAudioSource.Mic)
                    micMs = clock.Elapsed.TotalMilliseconds;
                else
                    systemMs = clock.Elapsed.TotalMilliseconds;
                return result;
            }))
            {
                session.Start();
                bool pendingMic = mic != null;
                bool pendingSystem = system != null;
                if ((pendingMic && !session.TrySubmit(ProbeAudioSource.Mic, mic.Track)) ||
                    (pendingSystem && !session.TrySubmit(ProbeAudioSource.System, system.Track)))
                    throw new WhisperPipeException(session.FailureCode ?? "recognition_failed");
                while (pendingMic || pendingSystem)
                {
                    CheckCancellation();
                    if (session.State == ProbeSessionState.Failed)
                        throw new WhisperPipeException(session.FailureCode);
                    ProbeSessionResult result;
                    if (pendingMic && session.TryTakeResult(ProbeAudioSource.Mic, out result))
                    {
                        micChars = result.Transcript.Length;
                        pendingMic = false;
                    }
                    if (pendingSystem && session.TryTakeResult(ProbeAudioSource.System, out result))
                    {
                        systemChars = result.Transcript.Length;
                        pendingSystem = false;
                    }
                    if (pendingMic || pendingSystem)
                        Cancellation.Token.WaitHandle.WaitOne(10);
                }
            }
            CheckCancellation();
            if (mic != null)
                Console.WriteLine("mic recognition_ms={0:F2} transcript_chars={1}", micMs, micChars);
            if (system != null)
                Console.WriteLine("system recognition_ms={0:F2} transcript_chars={1}", systemMs, systemChars);
        }

        private static void WriteNewTrack(string directory, string name, PcmTrack track, List<string> created)
        {
            string path = Path.Combine(directory, name);
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                created.Add(path);
                track.WriteWave(output);
            }
        }

        private static string CaptureMetrics(string source, WasapiCapture capture)
        {
            if (capture == null)
                return null;
            return String.Format(CultureInfo.InvariantCulture,
                "{0} samples={1} packets={2} discontinuities={3} timestamp_errors={4} first_qpc_100ns={5} rms={6:F6}",
                source, capture.Track.Count, capture.Packets, capture.Discontinuities, capture.InvalidTimestamps,
                capture.FirstPacketQpc100ns.HasValue ? capture.FirstPacketQpc100ns.Value.ToString() : "unavailable",
                capture.Track.Rms);
        }
    }
}
