using System;
using System.IO;
using System.Runtime.InteropServices;

namespace MeetingCopilot.WindowsProbe
{
    internal static class ProbeSelfTest
    {
        internal static void Run()
        {
            VerifyMixFormats();
            VerifyIndependentTracks();
            VerifyPacketBoundaries();
            VerifyFrozenBuffer();
        }

        private static void VerifyMixFormats()
        {
            IntPtr wave = Marshal.AllocCoTaskMem(40);
            try
            {
                Marshal.WriteInt16(wave, 0, unchecked((short)0xfffe));
                Marshal.WriteInt16(wave, 2, 2);
                Marshal.WriteInt32(wave, 4, 48000);
                Marshal.WriteInt16(wave, 12, 8);
                Marshal.WriteInt16(wave, 14, 32);
                Marshal.WriteInt16(wave, 16, 22);
                Marshal.StructureToPtr(new Guid("00000003-0000-0010-8000-00AA00389B71"), IntPtr.Add(wave, 24), false);
                MixFormat format = MixFormat.Read(wave);
                Require(format.Float && format.Channels == 2 && format.Rate == 48000, "extensible float format");

                var pcm = new MixFormat(16000, 1, 24, false);
                Require(pcm.ReadFrame(new byte[] { 0, 0, 192 }, 0) == -0.5, "signed PCM24");
                var values = new byte[8];
                Array.Copy(BitConverter.GetBytes(Single.NaN), values, 4);
                Array.Copy(BitConverter.GetBytes(1f), 0, values, 4, 4);
                Require(format.ReadFrame(values, 0) == 0.5, "non-finite interleaved samples");
                Marshal.WriteInt16(wave, 12, 4);
                try
                {
                    MixFormat.Read(wave);
                    Require(false, "invalid frame alignment rejected");
                }
                catch (NotSupportedException)
                {
                    // Expected; do not initialize WASAPI with this mix format.
                }
            }
            finally
            {
                Marshal.FreeCoTaskMem(wave);
            }
        }

        private static void VerifyIndependentTracks()
        {
            var mic = new PcmTrack(new MixFormat(48000, 2, 32, true), 2);
            var system = new PcmTrack(new MixFormat(16000, 1, 16, false), 2);
            byte[] sixFrames = new byte[48];
            for (int offset = 0; offset < sixFrames.Length; offset += 8)
            {
                Array.Copy(BitConverter.GetBytes(0.75f), 0, sixFrames, offset, 4);
                Array.Copy(BitConverter.GetBytes(0.25f), 0, sixFrames, offset + 4, 4);
            }
            mic.Append(sixFrames, 6, false);
            system.Append(null, 1, true);
            system.Append(BitConverter.GetBytes((short)-8192), 1, false);
            system.Append(null, 100, true);
            byte[] micWave = WaveBytes(mic);
            byte[] systemWave = WaveBytes(system);
            Require(System.Text.Encoding.ASCII.GetString(micWave, 0, 4) == "RIFF" &&
                System.Text.Encoding.ASCII.GetString(micWave, 36, 4) == "data", "WAV headers");
            Require(BitConverter.ToInt16(micWave, 22) == 1 && BitConverter.ToInt32(micWave, 24) == 16000 &&
                BitConverter.ToInt16(micWave, 34) == 16 && BitConverter.ToInt32(micWave, 40) == 4 &&
                micWave.Length == 48, "bounded mono 16 kHz PCM16 WAV");
            Require(BitConverter.ToInt16(micWave, 44) == 16384 && BitConverter.ToInt16(micWave, 46) == 16384 &&
                BitConverter.ToInt16(systemWave, 44) == 0 && BitConverter.ToInt16(systemWave, 46) == -8192,
                "mixdown, silent packets and source isolation");
            mic.Clear();
            Require(mic.Count == 0 && mic.Rms == 0 && system.Count == 2, "isolated reset");
        }

        private static void VerifyPacketBoundaries()
        {
            var format = new MixFormat(44100, 1, 16, false);
            var unsplit = new PcmTrack(format, 160);
            var split = new PcmTrack(format, 160);
            byte[] samples = new byte[882];
            for (int i = 0; i < 441; i++)
                Array.Copy(BitConverter.GetBytes((short)(i * 43 - 9000)), 0, samples, i * 2, 2);
            unsplit.Append(samples, 441, false);
            for (int i = 0; i < samples.Length; i += 2)
                split.Append(new[] { samples[i], samples[i + 1] }, 1, false);
            Require(split.IsFull && unsplit.IsFull, "fractional 44.1 kHz conversion");
            byte[] splitWave = WaveBytes(split);
            byte[] unsplitWave = WaveBytes(unsplit);
            for (int i = 0; i < unsplitWave.Length; i++)
                Require(unsplitWave[i] == splitWave[i], "packet boundaries don't change the PCM output");
        }

        private static byte[] WaveBytes(PcmTrack track)
        {
            using (var stream = new MemoryStream())
            {
                track.WriteWave(stream);
                return stream.ToArray();
            }
        }

        private static void VerifyFrozenBuffer()
        {
            int[] packets = { 1, 3, 2, 2, 1, 3, 1, 1, 2, 0 };
            int total = 0;
            int index = 0;
            WasapiCapture.DrainFrozenPackets(16, () => { }, remaining =>
            {
                Require(remaining == 16 - total, "remaining frozen capacity");
                int frames = packets[index++];
                total += frames;
                return frames;
            });
            Require(index == packets.Length && total == 16, "drain all frozen packets beyond the polling quota");

            bool overCapacity = false;
            try
            {
                WasapiCapture.DrainFrozenPackets(2, () => { }, remaining => 1);
            }
            catch (InvalidOperationException)
            {
                overCapacity = true;
            }
            Require(overCapacity, "fail if frozen packets exceed the endpoint capacity");

            int reads = 0;
            bool cancelled = false;
            try
            {
                WasapiCapture.DrainFrozenPackets(3, () =>
                {
                    if (reads == 1)
                        throw new OperationCanceledException();
                }, remaining =>
                {
                    reads++;
                    return 1;
                });
            }
            catch (OperationCanceledException)
            {
                cancelled = true;
            }
            Require(cancelled && reads == 1, "cancellation prevents reading another frozen packet");
        }

        private static void Require(bool condition, string description)
        {
            if (!condition)
                throw new InvalidOperationException("self-test failed: " + description);
        }
    }
}
