#if WHISPER_PIPE_SELF_TEST
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace MeetingCopilot.WindowsProbe
{
    internal static class WhisperPipeSelfTest
    {
        private const string PrivateText = "private helper output";

        internal static int Main(string[] args)
        {
            if (args.Length > 0)
                return FakeCli(args);

            string directory = Path.Combine(Path.GetTempPath(), "whisper-pipe-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            try
            {
                Run(directory);
                Console.WriteLine("whisper pipe self-test: passed");
                return 0;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine("whisper pipe self-test: " + error.Message);
                return 1;
            }
            finally
            {
                foreach (string file in Directory.GetFiles(directory))
                    File.Delete(file);
                Directory.Delete(directory);
            }
        }

        private static void Run(string directory)
        {
            var track = new PcmTrack(new MixFormat(16000, 1, 16, false), 16000);
            track.Append(BitConverter.GetBytes((short)6912), 1, false);
            track.Append(null, 15999, true);
            Require(Invoke(directory, "good", "pt-BR", track) == "olá cão", "Portuguese UTF-8 and stdin WAV");
            Require(Invoke(directory, "good", "en-US", track) == "hello", "English language mapping");
            Require(Invoke(directory, "empty", "en-US", track).Length == 0, "acknowledged silence");
            ExpectFailure(directory, "bad utf8", "invalid_utf8", track);
            ExpectFailure(directory, "bad output", "invalid_output", track);
            ExpectFailure(directory, "large stdout", "output_limit", track);
            ExpectFailure(directory, "large stderr", "output_limit", track);
            ExpectFailure(directory, "failed decode", "recognition_failed", track);
            ExpectFailure(directory, "bad exit", "recognition_failed", track);
            ExpectFailure(directory, "missing ack", "recognition_failed", track);
            VerifyCancellation(directory, track);
            track.Clear();
        }

        private static string Invoke(string directory, string mode, string locale, PcmTrack track)
        {
            string model = MakeModel(directory, mode);
            return WhisperPipe.Transcribe(typeof(WhisperPipeSelfTest).Assembly.Location, model, locale,
                track, TimeSpan.FromSeconds(10), CancellationToken.None);
        }

        private static string MakeModel(string directory, string mode)
        {
            string model = Path.Combine(directory, mode + " fixture.bin");
            File.WriteAllBytes(model, new byte[0]);
            return model;
        }

        private static void ExpectFailure(string directory, string mode, string expected, PcmTrack track)
        {
            try
            {
                Invoke(directory, mode, "en-US", track);
                throw new InvalidOperationException("expected rejection: " + mode);
            }
            catch (WhisperPipeException error)
            {
                Require(error.Code == expected && !error.Message.Contains(PrivateText) &&
                    !error.Message.Contains(directory) && error.InnerException == null, "sanitize " + mode);
            }
        }

        private static void VerifyCancellation(string directory, PcmTrack track)
        {
            string model = MakeModel(directory, "blocking");
            string marker = model + ".pid";
            using (var source = new CancellationTokenSource())
            {
                var cancel = Task.Factory.StartNew(() =>
                {
                    Require(SpinWait.SpinUntil(() => File.Exists(marker), 5000), "start blocking child");
                    source.Cancel();
                });
                try
                {
                    WhisperPipe.Transcribe(typeof(WhisperPipeSelfTest).Assembly.Location, model, "en-US",
                        track, TimeSpan.FromSeconds(10), source.Token);
                    throw new InvalidOperationException("expected cancellation");
                }
                catch (OperationCanceledException error)
                {
                    Require(error.CancellationToken == source.Token, "propagate caller cancellation");
                }
                finally
                {
                    cancel.GetAwaiter().GetResult();
                }
            }
            RequireExited(marker);
            string timeoutModel = MakeModel(directory, "blocking timeout");
            try
            {
                WhisperPipe.Transcribe(typeof(WhisperPipeSelfTest).Assembly.Location, timeoutModel, "en-US",
                    track, TimeSpan.FromSeconds(2), CancellationToken.None);
                throw new InvalidOperationException("expected timeout");
            }
            catch (WhisperPipeException error)
            {
                Require(error.Code == "timeout", "sanitized timeout");
            }
            RequireExited(timeoutModel + ".pid");
        }

        private static void RequireExited(string marker)
        {
            int pid = Int32.Parse(File.ReadAllText(marker), CultureInfo.InvariantCulture);
            try
            {
                using (var child = Process.GetProcessById(pid))
                    Require(child.HasExited, "child exited before cancellation or timeout returned");
            }
            catch (ArgumentException)
            {
                // The process ID has been reaped.
            }
        }

        private static int FakeCli(string[] args)
        {
            if (args.Length != 13 || args[0] != "-m" || !File.Exists(args[1]) ||
                args[2] != "-f" || args[3] != "-" || args[4] != "-l" || (args[5] != "pt" && args[5] != "en") ||
                args[6] != "-nt" || args[7] != "-np" || args[8] != "-ng" || args[9] != "-t" || args[10] != "4" ||
                args[11] != "-of" || args[12] != "probe")
                return 11;
            string model = Path.GetFileName(args[1]);
            if (model.StartsWith("blocking", StringComparison.Ordinal))
            {
                using (Process process = Process.GetCurrentProcess())
                    File.WriteAllText(args[1] + ".pid", process.Id.ToString(CultureInfo.InvariantCulture));
                Thread.Sleep(TimeSpan.FromSeconds(20));
                return 12;
            }
            using (var reader = new BinaryReader(Console.OpenStandardInput()))
            {
                byte[] wave = reader.ReadBytes(44 + 32000);
                if (wave.Length != 32044 || Encoding.ASCII.GetString(wave, 0, 4) != "RIFF" ||
                    BitConverter.ToInt16(wave, 44) != 6912 || reader.BaseStream.ReadByte() != -1)
                    return 13;
            }
            if (!model.StartsWith("missing ack", StringComparison.Ordinal))
                Console.Error.WriteLine("read_audio_data: read 32044 bytes from stdin");
            if (model.StartsWith("bad exit", StringComparison.Ordinal))
            {
                Console.Error.WriteLine(PrivateText);
                return 14;
            }
            if (model.StartsWith("failed decode", StringComparison.Ordinal))
                Console.Error.WriteLine("error: " + PrivateText);
            if (model.StartsWith("large stderr", StringComparison.Ordinal))
                Console.Error.WriteLine(new string('S', 65537));

            byte[] output;
            if (model.StartsWith("large stdout", StringComparison.Ordinal))
                output = new byte[65537];
            else if (model.StartsWith("bad utf8", StringComparison.Ordinal))
                output = new byte[] { 0xc0, 0xaf };
            else if (model.StartsWith("bad output", StringComparison.Ordinal))
                output = new byte[] { 0x1b, 0x41 };
            else if (model.StartsWith("empty", StringComparison.Ordinal))
                output = new byte[0];
            else
                output = Encoding.UTF8.GetBytes(args[5] == "pt" ? "  olá cão\r\n" : " hello\r\n");
            using (Stream stream = Console.OpenStandardOutput())
                stream.Write(output, 0, output.Length);
            return 0;
        }

        private static void Require(bool condition, string message)
        {
            if (!condition)
                throw new InvalidOperationException(message);
        }
    }
}
#endif
