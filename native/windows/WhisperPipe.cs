using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace MeetingCopilot.WindowsProbe
{
    internal sealed class WhisperPipeException : Exception
    {
        internal string Code { get; private set; }

        internal WhisperPipeException(string code) : base("Local recognition failed: " + code)
        {
            Code = code;
        }
    }

    // Adapter for the trusted, pinned whisper.cpp v1.9.2 CLI. The caller owns
    // model authorization and provenance of the executable, DLLs and model.
    internal static class WhisperPipe
    {
        private const int OutputLimit = 64 * 1024;
        private const int CleanupTimeoutMs = 5000;
        private static readonly UTF8Encoding StrictUtf8 = new UTF8Encoding(false, true);

        internal static string Transcribe(string executablePath, string modelPath, string locale,
            PcmTrack track, TimeSpan timeout, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (track == null || track.Count < 1 || track.Count > 60 * PcmTrack.Rate || timeout <= TimeSpan.Zero)
                throw new WhisperPipeException("invalid_input");

            string language;
            switch (locale)
            {
                case "pt-BR": language = "pt"; break;
                case "en-US": language = "en"; break;
                default: throw new WhisperPipeException("invalid_input");
            }

            try
            {
                string executable = ResolveLocalFile(executablePath, ".exe");
                string model = ResolveLocalFile(modelPath, ".bin");
                var info = new ProcessStartInfo
                {
                    FileName = executable,
                    // A normalized file path cannot end in a separator; literal
                    // double quotes are rejected. No shell interprets this argv.
                    // For stdin, v1.9.2 needs a nonempty output base to
                    // enable its stdout segment callback. Without an output
                    // format flag, this does not create a file.
                    Arguments = "-m \"" + model + "\" -f - -l " + language + " -nt -np -ng -t 4 -of probe",
                    WorkingDirectory = Path.GetDirectoryName(executable),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardInput = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                info.EnvironmentVariables.Clear();
                info.EnvironmentVariables["SystemRoot"] = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                return Invoke(info, track, timeout, cancellationToken);
            }
            catch (DecoderFallbackException)
            {
                throw new WhisperPipeException("invalid_utf8");
            }
            catch (IOException)
            {
                throw new WhisperPipeException("local_io_failed");
            }
            catch (UnauthorizedAccessException)
            {
                throw new WhisperPipeException("local_io_failed");
            }
            catch (Win32Exception)
            {
                throw new WhisperPipeException("process_failed");
            }
            catch (ArgumentException)
            {
                throw new WhisperPipeException("invalid_input");
            }
            catch (NotSupportedException)
            {
                throw new WhisperPipeException("invalid_input");
            }
            catch (InvalidOperationException)
            {
                throw new WhisperPipeException("process_failed");
            }
        }

        internal static string ResolveLocalFile(string path, string extension)
        {
            if (String.IsNullOrEmpty(path) || path.Length < 4 || path[1] != ':' ||
                (path[2] != '\\' && path[2] != '/') || path.IndexOf('"') >= 0)
                throw new WhisperPipeException("invalid_input");
            var file = new FileInfo(Path.GetFullPath(path));
            if (!String.Equals(file.Extension, extension, StringComparison.OrdinalIgnoreCase) ||
                !file.Exists || (file.Attributes & FileAttributes.ReparsePoint) != 0 ||
                new DriveInfo(file.Directory.Root.FullName).DriveType != DriveType.Fixed)
                throw new WhisperPipeException("local_file_unavailable");
            for (DirectoryInfo directory = file.Directory; directory != null; directory = directory.Parent)
            {
                if ((directory.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new WhisperPipeException("local_file_unavailable");
            }
            return file.FullName;
        }

        private static string Invoke(ProcessStartInfo info, PcmTrack track, TimeSpan timeout,
            CancellationToken cancellationToken)
        {
            var stdout = new byte[OutputLimit];
            var stderr = new byte[OutputLimit];
            using (var process = new Process { StartInfo = info })
            {
                cancellationToken.ThrowIfCancellationRequested();
                var clock = Stopwatch.StartNew();
                if (!process.Start())
                    throw new WhisperPipeException("process_failed");
                var workers = new List<Task<int>>(3);
                try
                {
                    workers.Add(StartWorker(() => SendWave(process.StandardInput.BaseStream, track)));
                    var output = StartWorker(() => ReadOutput(process.StandardOutput.BaseStream, stdout));
                    workers.Add(output);
                    var diagnostics = StartWorker(() => ReadOutput(process.StandardError.BaseStream, stderr));
                    workers.Add(diagnostics);
                    AwaitResult(process, workers, clock, timeout, cancellationToken);

                    if (process.ExitCode != 0 || !AcknowledgedInput(stderr, diagnostics.Result, track.Count))
                        throw new WhisperPipeException("recognition_failed");
                    string text = StrictUtf8.GetString(stdout, 0, output.Result);
                    foreach (char character in text)
                    {
                        if (Char.IsControl(character) && character != '\r' &&
                            character != '\n' && character != '\t')
                            throw new WhisperPipeException("invalid_output");
                    }
                    cancellationToken.ThrowIfCancellationRequested();
                    return text.Trim();
                }
                finally
                {
                    try
                    {
                        Finish(process, workers);
                    }
                    finally
                    {
                        Array.Clear(stdout, 0, stdout.Length);
                        Array.Clear(stderr, 0, stderr.Length);
                    }
                }
            }
        }

        private static Task<int> StartWorker(Func<int> work)
        {
            return Task.Factory.StartNew(work, CancellationToken.None,
                TaskCreationOptions.LongRunning, TaskScheduler.Default);
        }

        private static int SendWave(Stream input, PcmTrack track)
        {
            using (input)
            {
                track.WriteWave(input);
                return 0;
            }
        }

        private static int ReadOutput(Stream input, byte[] buffer)
        {
            using (input)
            {
                int used = 0;
                while (used < buffer.Length)
                {
                    int read = input.Read(buffer, used, buffer.Length - used);
                    if (read == 0)
                        return used;
                    used += read;
                }
                if (input.ReadByte() != -1)
                    throw new WhisperPipeException("output_limit");
                return used;
            }
        }

        private static void AwaitResult(Process process, List<Task<int>> workers, Stopwatch clock,
            TimeSpan timeout, CancellationToken cancellationToken)
        {
            while (true)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (clock.Elapsed >= timeout)
                    throw new WhisperPipeException("timeout");
                bool complete = true;
                foreach (var worker in workers)
                {
                    if (worker.IsFaulted)
                        throw (worker.Exception.GetBaseException() as WhisperPipeException) ??
                            new WhisperPipeException("pipe_failed");
                    complete &= worker.IsCompleted;
                }
                if (complete && process.HasExited)
                    return;
                cancellationToken.WaitHandle.WaitOne(20);
            }
        }

        private static bool AcknowledgedInput(byte[] stderr, int length, int samples)
        {
            // v1.9.2 can exit zero when it skips an invalid input. Check its
            // stdin decode acknowledgement and fail on any CLI error line.
            int waveBytes = 44 + samples * sizeof(short);
            byte[] expected = Encoding.ASCII.GetBytes("read_audio_data: read " +
                waveBytes.ToString(CultureInfo.InvariantCulture) + " bytes from stdin");
            byte[] error = Encoding.ASCII.GetBytes("error:");
            bool acknowledged = false;
            for (int start = 0, end = 0; end <= length; end++)
            {
                if (end < length && stderr[end] != '\n')
                    continue;
                int lineLength = end - start;
                if (lineLength > 0 && stderr[end - 1] == '\r')
                    lineLength--;
                if (lineLength >= error.Length && Matches(stderr, start, error))
                    return false;
                if (lineLength == expected.Length && Matches(stderr, start, expected))
                    acknowledged = true;
                start = end + 1;
            }
            return acknowledged;
        }

        private static bool Matches(byte[] source, int start, byte[] text)
        {
            for (int i = 0; i < text.Length; i++)
            {
                if (source[start + i] != text[i])
                    return false;
            }
            return true;
        }

        private static void Finish(Process process, List<Task<int>> workers)
        {
            try
            {
                if (!process.HasExited)
                {
                    try
                    {
                        process.Kill();
                    }
                    catch (InvalidOperationException)
                    {
                        if (!process.HasExited)
                            throw;
                    }
                    catch (Win32Exception)
                    {
                        if (!process.HasExited)
                            throw;
                    }
                }
                if (!process.WaitForExit(CleanupTimeoutMs))
                    throw new WhisperPipeException("cleanup_failed");
                try
                {
                    if (!Task.WaitAll(workers.ToArray(), CleanupTimeoutMs))
                        throw new WhisperPipeException("cleanup_failed");
                }
                catch (AggregateException)
                {
                    // A killed child can close its pipes before the workers finish.
                    // The tasks are settled, and the original failure is retained.
                }
            }
            catch (InvalidOperationException)
            {
                throw new WhisperPipeException("cleanup_failed");
            }
            catch (Win32Exception)
            {
                throw new WhisperPipeException("cleanup_failed");
            }
        }
    }
}
