using System;
using System.Runtime.InteropServices;

namespace MeetingCopilot.WindowsProbe
{
    internal sealed class WasapiCapture : IDisposable
    {
        private const uint SharedLoopback = 0x00020000;
        private const uint SilentPacket = 0x2;
        private const uint Discontinuity = 0x1;
        private const uint TimestampError = 0x4;
        private IMMDeviceEnumerator enumerator;
        private IMMDevice endpoint;
        private IAudioClient client;
        private IAudioCaptureClient capture;
        private bool started;
        private byte[] packet;
        private MixFormat format;

        internal PcmTrack Track { get; private set; }
        internal long Packets { get; private set; }
        internal long Discontinuities { get; private set; }
        internal long InvalidTimestamps { get; private set; }
        internal ulong? FirstPacketQpc100ns { get; private set; }

        internal WasapiCapture(bool loopback, int seconds)
        {
            IntPtr mix = IntPtr.Zero;
            try
            {
                enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
                // ERole.Multimedia, with either EDataFlow.Render or Capture.
                Check(enumerator.GetDefaultAudioEndpoint(loopback ? 0 : 1, 1, out endpoint));
                object audioClient;
                Guid clientId = typeof(IAudioClient).GUID;
                Check(endpoint.Activate(ref clientId, 23, IntPtr.Zero, out audioClient));
                client = (IAudioClient)audioClient;
                Check(client.GetMixFormat(out mix));
                format = MixFormat.Read(mix);
                Check(client.Initialize(0, loopback ? SharedLoopback : 0u, 1000000, 0, mix, IntPtr.Zero));
                uint frames;
                Check(client.GetBufferSize(out frames));
                if (frames == 0 || frames > format.Rate * 2)
                    throw new InvalidOperationException();
                packet = new byte[checked((int)frames * format.BlockBytes)];
                Track = new PcmTrack(format, seconds * PcmTrack.Rate);
                object captureClient;
                Guid captureId = typeof(IAudioCaptureClient).GUID;
                Check(client.GetService(ref captureId, out captureClient));
                capture = (IAudioCaptureClient)captureClient;
            }
            catch
            {
                Dispose();
                throw;
            }
            finally
            {
                Marshal.FreeCoTaskMem(mix);
            }
        }

        internal void Start()
        {
            Check(client.Start());
            started = true;
        }

        internal void Drain()
        {
            // Bound work for one source so the other is serviced even under load.
            for (int packets = 0; packets < 8 && !Track.IsFull; packets++)
            {
                if (ReadPacket(packet.Length / format.BlockBytes) == 0)
                    return;
            }
        }

        internal void DrainStopped(Action checkCancellation)
        {
            if (started)
                throw new InvalidOperationException();
            DrainFrozenPackets(packet.Length / format.BlockBytes, checkCancellation,
                remaining => Track.IsFull ? 0 : ReadPacket(remaining));
        }

        internal static void DrainFrozenPackets(int endpointBufferFrames, Action checkCancellation,
            Func<int, int> readPacket)
        {
            // After Stop, no more packets are produced. Bound the total work
            // by the capacity of the frozen endpoint buffer, not a polling quota.
            int remaining = endpointBufferFrames;
            while (true)
            {
                checkCancellation();
                int frames = readPacket(remaining);
                if (frames == 0)
                    return;
                if (frames < 0 || frames > remaining)
                    throw new InvalidOperationException();
                remaining -= frames;
            }
        }

        private int ReadPacket(int maximumFrames)
        {
            uint pending;
            Check(capture.GetNextPacketSize(out pending));
            if (pending == 0)
                return 0;
            if (pending > maximumFrames)
                throw new InvalidOperationException();

            IntPtr data;
            uint frames;
            uint flags;
            ulong devicePosition;
            ulong qpc100ns;
            Check(capture.GetBuffer(out data, out frames, out flags, out devicePosition, out qpc100ns));
            if (frames == 0)
                return 0;

            try
            {
                if (frames > maximumFrames)
                    throw new InvalidOperationException();
                bool silent = (flags & SilentPacket) != 0;
                if (!silent)
                {
                    if (data == IntPtr.Zero)
                        throw new InvalidOperationException();
                    Marshal.Copy(data, packet, 0, (int)frames * format.BlockBytes);
                }
                if ((flags & TimestampError) != 0)
                    InvalidTimestamps++;
                if (Packets == 0 && (flags & TimestampError) == 0)
                    FirstPacketQpc100ns = qpc100ns;
                if ((flags & Discontinuity) != 0)
                    Discontinuities++;
                Packets++;
                Track.Append(packet, (int)frames, silent);
                return (int)frames;
            }
            finally
            {
                Check(capture.ReleaseBuffer(frames));
            }
        }

        internal void Stop()
        {
            if (!started)
                return;
            Check(client.Stop());
            started = false;
        }

        public void Dispose()
        {
            try
            {
                if (started)
                    client.Stop(); // Release everything even if the endpoint is invalidated.
            }
            finally
            {
                started = false;
                Release(ref capture);
                Release(ref client);
                Release(ref endpoint);
                Release(ref enumerator);
                if (packet != null)
                    Array.Clear(packet, 0, packet.Length);
                if (Track != null)
                    Track.Clear();
            }
        }

        private static void Check(int hr)
        {
            if (hr < 0)
                throw new COMException("WASAPI call failed.", hr);
        }

        private static void Release<T>(ref T value) where T : class
        {
            if (value != null)
            {
                Marshal.ReleaseComObject(value);
                value = null;
            }
        }
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int flow, uint states, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice endpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid id, uint classContext, IntPtr activationParameters,
            [MarshalAs(UnmanagedType.IUnknown)] out object instance);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, uint flags, long bufferDuration,
            long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint frames);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closestMatch);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr eventHandle);
        [PreserveSig] int GetService(ref Guid id, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags,
            out ulong devicePosition, out ulong qpc100ns);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }
}
