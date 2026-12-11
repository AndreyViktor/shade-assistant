using System;
using System.Threading;
using System.Threading.Tasks;

namespace MeetingCopilot.WindowsProbe
{
    internal enum ProbeAudioSource { Mic, System }

    internal enum ProbeSessionState { Created, Running, Pausing, Paused, Failed, Stopping, Stopped }

    internal sealed class ProbeSessionResult
    {
        internal ProbeAudioSource Source { get; private set; }
        internal long Generation { get; private set; }
        internal string Transcript { get; private set; }

        internal ProbeSessionResult(ProbeAudioSource source, long generation, string transcript)
        {
            Source = source;
            Generation = generation;
            Transcript = transcript;
        }
    }

    internal sealed class ProbeSession : IDisposable
    {
        private sealed class SourceSlot
        {
            internal bool Busy;
            internal ProbeSessionResult Result;
        }

        private readonly object gate = new object();
        private readonly object transitions = new object();
        private readonly SourceSlot mic = new SourceSlot();
        private readonly SourceSlot system = new SourceSlot();
        private readonly Func<ProbeAudioSource, PcmTrack, CancellationToken, string> infer;
        private ProbeSessionState state;
        private long generation;
        private string failureCode;
        private CancellationTokenSource cancellation;

        // The engine must respond to cancellation; lifecycle transitions wait
        // for the engine and PCM cleanup before returning.
        internal ProbeSession(Func<ProbeAudioSource, PcmTrack, CancellationToken, string> infer)
        {
            if (infer == null)
                throw new ArgumentNullException("infer");
            this.infer = infer;
        }

        internal ProbeSessionState State { get { lock (gate) return state; } }
        internal long Generation { get { lock (gate) return generation; } }
        internal string FailureCode { get { lock (gate) return failureCode; } }

        internal void Start() { Begin(ProbeSessionState.Created); }

        internal void Resume() { Begin(ProbeSessionState.Paused); }

        private void Begin(ProbeSessionState expected)
        {
            lock (transitions)
            lock (gate)
            {
                if (state != expected)
                    throw new InvalidOperationException("Invalid probe session transition.");
                cancellation = new CancellationTokenSource();
                generation++;
                state = ProbeSessionState.Running;
            }
        }

        internal void Pause()
        {
            lock (transitions)
            {
                lock (gate)
                {
                    if (state != ProbeSessionState.Running)
                        throw new InvalidOperationException("Invalid probe session transition.");
                    Invalidate(ProbeSessionState.Pausing);
                }
                EndGeneration();
                CompleteTransition(ProbeSessionState.Paused);
            }
        }

        internal void Stop()
        {
            lock (transitions)
            {
                lock (gate)
                {
                    if (state == ProbeSessionState.Stopped)
                        return;
                    if (state == ProbeSessionState.Failed && cancellation == null)
                        throw new WhisperPipeException("cleanup_failed");
                    Invalidate(ProbeSessionState.Stopping);
                }
                EndGeneration();
                CompleteTransition(ProbeSessionState.Stopped);
            }
        }

        public void Dispose() { Stop(); }

        // A true return transfers exclusive ownership of the track. A busy
        // source applies backpressure rather than buffering or overwriting.
        internal bool TrySubmit(ProbeAudioSource source, PcmTrack track)
        {
            var slot = Slot(source);
            if (track == null)
                throw new ArgumentNullException("track");
            lock (gate)
            {
                if (state != ProbeSessionState.Running || slot.Busy || slot.Result != null)
                    return false;
                long startedGeneration = generation;
                var owner = cancellation;
                slot.Busy = true;
                try
                {
                    Task.Factory.StartNew(() => Run(source, slot, track, startedGeneration, owner),
                        CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
                }
                catch
                {
                    slot.Busy = false;
                    throw;
                }
                return true;
            }
        }

        // Pulling results keeps delivery under the same lock as invalidation:
        // no engine callback can publish an old transcript after a transition.
        internal bool TryTakeResult(ProbeAudioSource source, out ProbeSessionResult result)
        {
            var slot = Slot(source);
            lock (gate)
            {
                result = state == ProbeSessionState.Running ? slot.Result : null;
                slot.Result = null;
                return result != null;
            }
        }

        private SourceSlot Slot(ProbeAudioSource source)
        {
            switch (source)
            {
                case ProbeAudioSource.Mic: return mic;
                case ProbeAudioSource.System: return system;
                default: throw new ArgumentOutOfRangeException("source");
            }
        }

        private void Run(ProbeAudioSource source, SourceSlot slot, PcmTrack track, long startedGeneration,
            CancellationTokenSource owner)
        {
            string transcript = null;
            bool cleanupFailed = false;
            try
            {
                owner.Token.ThrowIfCancellationRequested();
                transcript = infer(source, track, owner.Token);
            }
            catch (WhisperPipeException error)
            {
                cleanupFailed = error.Code == "cleanup_failed";
            }
            catch (Exception)
            {
                // Invalidation already covers expected cancellation. Other
                // engine errors must not carry raw helper diagnostics.
            }
            finally
            {
                track.Clear();
            }

            lock (gate)
            {
                // A stale transcript is discardable, but a child that could
                // not be joined is still a failure of this session's cleanup.
                if (cleanupFailed)
                    failureCode = "cleanup_failed";
                if (state != ProbeSessionState.Running || generation != startedGeneration)
                {
                    Complete(slot);
                    return;
                }
                if (transcript != null)
                {
                    slot.Result = new ProbeSessionResult(source, generation, transcript);
                    Complete(slot);
                    return;
                }
                if (!cleanupFailed)
                    failureCode = "recognition_failed";
                Invalidate(ProbeSessionState.Failed);
            }

            try
            {
                // No session lock while engine cancellation handlers run.
                Cancel(owner);
            }
            finally
            {
                lock (gate) Complete(slot);
            }
        }

        private void Invalidate(ProbeSessionState next)
        {
            generation++;
            mic.Result = null;
            system.Result = null;
            state = next;
        }

        private void Complete(SourceSlot slot)
        {
            slot.Busy = false;
            Monitor.PulseAll(gate);
        }

        private void EndGeneration()
        {
            var owner = cancellation;
            if (owner == null)
                return;
            Cancel(owner);
            lock (gate)
            {
                while (mic.Busy || system.Busy)
                    Monitor.Wait(gate);
                cancellation = null;
            }
            owner.Dispose();
        }

        private void CompleteTransition(ProbeSessionState next)
        {
            lock (gate)
            {
                if (failureCode == "cleanup_failed")
                {
                    state = ProbeSessionState.Failed;
                    throw new WhisperPipeException(failureCode);
                }
                state = next;
            }
        }

        private static void Cancel(CancellationTokenSource owner)
        {
            try
            {
                owner.Cancel();
            }
            catch (AggregateException)
            {
                // The token remains signaled and all callbacks have been
                // attempted. The caller still waits for both workers.
            }
        }
    }
}
