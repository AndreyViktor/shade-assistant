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
        private static volatile bool cancelled;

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

            int seconds;
            if (args.Length != 4 || args[0] != "--capture" ||
                (args[1] != "mic" && args[1] != "system" && args[1] != "both") ||
                !Int32.TryParse(args[2], NumberStyles.None, CultureInfo.InvariantCulture, out seconds) ||
                seconds < 1 || seconds > 60)
            {
                Console.Error.WriteLine("Usage: --self-test | --capture <mic|system|both> <seconds:1-60> <existing-local-directory>");
                return 2;
            }

            try
            {
                string directory = Path.GetFullPath(args[3]);
                string root = Path.GetPathRoot(directory);
                if (root.StartsWith(@"\\", StringComparison.Ordinal) ||
                    new DriveInfo(root).DriveType != DriveType.Fixed || !Directory.Exists(directory))
                    throw new IOException();
                for (var parent = new DirectoryInfo(directory); parent != null; parent = parent.Parent)
                {
                    if ((parent.Attributes & FileAttributes.ReparsePoint) != 0)
                        throw new IOException();
                }

                bool useMic = args[1] != "system";
                bool useSystem = args[1] != "mic";
                ValidateNewOutput(directory, useMic, useSystem);
                Console.CancelKeyPress += CancelCapture;
                try
                {
                    Capture(directory, seconds, useMic, useSystem);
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
            catch (Exception)
            {
                Console.Error.WriteLine("probe_failed");
                return 1;
            }
        }

        private static void ValidateNewOutput(string directory, bool useMic, bool useSystem)
        {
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
            cancelled = true;
        }

        private static void CheckCancellation()
        {
            if (cancelled)
                throw new OperationCanceledException();
        }

        private static void Capture(string directory, int seconds, bool useMic, bool useSystem)
        {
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
                SaveTracks(directory, mic, system);
                Console.WriteLine("capture_ms={0:F2} cpu_ms={1:F2} peak_working_set_bytes={2}", captureMs, cpuMs,
                    process.PeakWorkingSet64);
                Report("mic", mic);
                Report("system", system);
            }
        }

        private static void SaveTracks(string directory, WasapiCapture mic, WasapiCapture system)
        {
            CheckCancellation();
            // Lack of packets (common in loopback when nothing is played) is not
            // evidence of a captured source and must not produce an empty WAV.
            if ((mic != null && mic.Track.Count == 0) || (system != null && system.Track.Count == 0))
            {
                Console.Error.WriteLine("no_capture_frames");
                throw new InvalidOperationException();
            }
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

        private static void WriteNewTrack(string directory, string name, PcmTrack track, List<string> created)
        {
            string path = Path.Combine(directory, name);
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                created.Add(path);
                track.WriteWave(output);
            }
        }

        private static void Report(string source, WasapiCapture capture)
        {
            if (capture != null)
            {
                Console.WriteLine("{0} samples={1} packets={2} discontinuities={3} timestamp_errors={4} first_qpc_100ns={5} rms={6:F6}",
                    source, capture.Track.Count, capture.Packets, capture.Discontinuities, capture.InvalidTimestamps,
                    capture.FirstPacketQpc100ns.HasValue ? capture.FirstPacketQpc100ns.Value.ToString() : "unavailable",
                    capture.Track.Rms);
            }
        }
    }
}
