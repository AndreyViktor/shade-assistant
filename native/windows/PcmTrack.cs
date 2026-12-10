using System;
using System.IO;
using System.Runtime.InteropServices;

namespace MeetingCopilot.WindowsProbe
{
    internal sealed class MixFormat
    {
        private static readonly Guid PcmSubtype = new Guid("00000001-0000-0010-8000-00AA00389B71");
        private static readonly Guid FloatSubtype = new Guid("00000003-0000-0010-8000-00AA00389B71");

        internal int Rate { get; private set; }
        internal int Channels { get; private set; }
        internal int SampleBytes { get; private set; }
        internal int BlockBytes { get { return Channels * SampleBytes; } }
        internal bool Float { get; private set; }

        internal MixFormat(int rate, int channels, int bits, bool floatingPoint)
        {
            if (rate < 8000 || rate > 192000 || channels < 1 || channels > 8 ||
                (floatingPoint ? bits != 32 : bits != 16 && bits != 24 && bits != 32))
                throw new NotSupportedException();
            Rate = rate;
            Channels = channels;
            SampleBytes = bits / 8;
            Float = floatingPoint;
        }

        internal static MixFormat Read(IntPtr data)
        {
            int tag = (ushort)Marshal.ReadInt16(data);
            if (tag == 0xfffe && (ushort)Marshal.ReadInt16(data, 16) >= 22)
            {
                Guid subtype = (Guid)Marshal.PtrToStructure(IntPtr.Add(data, 24), typeof(Guid));
                if (subtype == PcmSubtype)
                    tag = 1;
                else if (subtype == FloatSubtype)
                    tag = 3;
            }
            if (tag != 1 && tag != 3)
                throw new NotSupportedException();
            var format = new MixFormat(Marshal.ReadInt32(data, 4), (ushort)Marshal.ReadInt16(data, 2),
                (ushort)Marshal.ReadInt16(data, 14), tag == 3);
            if (format.BlockBytes != (ushort)Marshal.ReadInt16(data, 12))
                throw new NotSupportedException();
            return format;
        }

        internal double ReadFrame(byte[] packet, int offset)
        {
            double sum = 0;
            for (int channel = 0; channel < Channels; channel++, offset += SampleBytes)
            {
                if (Float)
                {
                    float value = BitConverter.ToSingle(packet, offset);
                    if (!Single.IsNaN(value) && !Single.IsInfinity(value))
                        sum += value;
                }
                else if (SampleBytes == 2)
                    sum += BitConverter.ToInt16(packet, offset) / 32768.0;
                else if (SampleBytes == 3)
                {
                    int value = packet[offset] << 8 | packet[offset + 1] << 16 | packet[offset + 2] << 24;
                    sum += value / 2147483648.0;
                }
                else
                    sum += BitConverter.ToInt32(packet, offset) / 2147483648.0;
            }
            return Math.Min(1, Math.Max(-1, sum / Channels));
        }
    }

    internal sealed class PcmTrack
    {
        internal const int Rate = 16000;
        private readonly MixFormat format;
        private readonly short[] samples;
        private int binWeight;
        private double binSum;
        private double squaredSum;

        internal int Count { get; private set; }
        internal bool IsFull { get { return Count == samples.Length; } }
        internal double Rms { get { return Count == 0 ? 0 : Math.Sqrt(squaredSum / Count); } }

        internal PcmTrack(MixFormat format, int capacity)
        {
            this.format = format;
            samples = new short[capacity];
        }

        internal void Append(byte[] packet, int frames, bool silent)
        {
            // Average sample overlap in integer time units. The unfinished bin
            // remains local to this source and survives packet boundaries.
            for (int frame = 0; frame < frames && !IsFull; frame++)
            {
                double value = silent ? 0 : format.ReadFrame(packet, frame * format.BlockBytes);
                int remaining = Rate;
                while (remaining > 0 && !IsFull)
                {
                    int weight = Math.Min(remaining, format.Rate - binWeight);
                    binSum += value * weight;
                    binWeight += weight;
                    remaining -= weight;
                    if (binWeight == format.Rate)
                    {
                        double average = binSum / binWeight;
                        samples[Count++] = (short)Math.Min(32767, Math.Round(average * 32768));
                        squaredSum += average * average;
                        binWeight = 0;
                        binSum = 0;
                    }
                }
            }
        }

        internal void WriteWave(Stream stream)
        {
            using (var writer = new BinaryWriter(stream, System.Text.Encoding.ASCII, true))
            {
                int dataSize = Count * sizeof(short);
                writer.Write(new[] { 'R', 'I', 'F', 'F' });
                writer.Write(36 + dataSize);
                writer.Write(new[] { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' });
                writer.Write(16);
                writer.Write((short)1); // PCM
                writer.Write((short)1); // mono
                writer.Write(Rate);
                writer.Write(Rate * sizeof(short));
                writer.Write((short)sizeof(short));
                writer.Write((short)16);
                writer.Write(new[] { 'd', 'a', 't', 'a' });
                writer.Write(dataSize);
                for (int i = 0; i < Count; i++)
                    writer.Write(samples[i]);
            }
        }

        internal void Clear()
        {
            Array.Clear(samples, 0, samples.Length);
            Count = 0;
            binWeight = 0;
            binSum = 0;
            squaredSum = 0;
        }
    }
}
