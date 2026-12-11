#if PROBE_SESSION_SELF_TEST
using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace MeetingCopilot.WindowsProbe
{
    internal static class ProbeSessionSelfTest
    {
        private static readonly TimeSpan TestTimeout = TimeSpan.FromSeconds(5);

        internal static int Main()
        {
            try
            {
                VerifyCanaries();
                VerifyTransition(true);
                VerifyTransition(false);
                VerifyFailureCancelsPeer();
                VerifyCleanupFailure(true);
                VerifyCleanupFailure(false);
                Console.WriteLine("probe session self-test: passed");
                return 0;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine("probe session self-test: " + error.Message);
                return 1;
            }
        }

        private static void VerifyCanaries()
        {
            var mic = Canary(1111);
            var system = Canary(-2222);
            using (var session = new ProbeSession((source, track, token) =>
            {
                using (var wave = new MemoryStream())
                {
                    track.WriteWave(wave);
                    return BitConverter.ToInt16(wave.ToArray(), 44).ToString();
                }
            }))
            {
                Require(!session.TrySubmit(ProbeAudioSource.Mic, mic), "reject before start");
                session.Start();
                Require(session.TrySubmit(ProbeAudioSource.Mic, mic), "submit mic");
                Require(session.TrySubmit(ProbeAudioSource.System, system), "submit system");
                var overflow = Canary(3333);
                Require(!session.TrySubmit(ProbeAudioSource.System, overflow), "bounded source slot");
                Require(overflow.Count == 1, "rejected track ownership retained");
                overflow.Clear();
                var micResult = Take(session, ProbeAudioSource.Mic);
                var systemResult = Take(session, ProbeAudioSource.System);
                Require(micResult.Transcript == "1111" && micResult.Source == ProbeAudioSource.Mic, "mic canary");
                Require(systemResult.Transcript == "-2222" && systemResult.Source == ProbeAudioSource.System, "system canary");
                Require(micResult.Generation == systemResult.Generation && micResult.Generation == session.Generation,
                    "independent sources share generation");
                Require(mic.Count == 0 && system.Count == 0, "accepted PCM cleared");
            }
        }

        private static void VerifyTransition(bool pause)
        {
            using (var started = new ManualResetEventSlim())
            using (var seenCancellation = new ManualResetEventSlim())
            using (var release = new ManualResetEventSlim())
            {
                int calls = 0;
                using (var session = new ProbeSession((source, track, token) =>
                {
                    if (Interlocked.Increment(ref calls) > 1)
                        return "new";
                    started.Set();
                    Require(token.WaitHandle.WaitOne(TestTimeout), "engine cancellation seen");
                    seenCancellation.Set();
                    Require(release.Wait(TestTimeout), "release delayed engine");
                    return "late";
                }))
                {
                    session.Start();
                    long generation = session.Generation;
                    var active = Canary(1234);
                    Require(session.TrySubmit(ProbeAudioSource.Mic, active), "submit active engine");
                    Require(started.Wait(TestTimeout), "engine started");
                    var transition = Task.Run(() =>
                    {
                        if (pause) session.Pause();
                        else session.Stop();
                    });
                    try
                    {
                        Require(seenCancellation.Wait(TestTimeout), "transition cancels active inference");
                        Require(!transition.IsCompleted, "transition waits for inference");
                        Require(session.Generation > generation, "transition invalidates generation");
                    }
                    finally
                    {
                        release.Set();
                    }
                    Require(transition.Wait(TestTimeout), "transition completes after engine exit");
                    ProbeSessionResult late;
                    Require(!session.TryTakeResult(ProbeAudioSource.Mic, out late), "old result discarded");
                    Require(active.Count == 0, "cancelled PCM cleared");
                    if (pause)
                    {
                        Require(session.State == ProbeSessionState.Paused, "paused state");
                        long pausedGeneration = session.Generation;
                        session.Resume();
                        Require(session.TrySubmit(ProbeAudioSource.Mic, Canary(4567)), "submit resumed inference");
                        var next = Take(session, ProbeAudioSource.Mic);
                        Require(next.Generation > pausedGeneration && next.Transcript == "new", "new generation only");
                    }
                    session.Stop();
                    session.Stop();
                    Require(session.State == ProbeSessionState.Stopped, "idempotent stopped state");
                }
            }
        }

        private static void VerifyFailureCancelsPeer()
        {
            using (var systemStarted = new ManualResetEventSlim())
            using (var systemCancelled = new ManualResetEventSlim())
            using (var session = new ProbeSession((source, track, token) =>
            {
                if (source == ProbeAudioSource.Mic)
                {
                    Require(systemStarted.Wait(TestTimeout), "peer starts");
                    throw new InvalidOperationException("private engine diagnostic");
                }
                systemStarted.Set();
                if (token.WaitHandle.WaitOne(TestTimeout))
                    systemCancelled.Set();
                return "late peer";
            }))
            {
                session.Start();
                var system = Canary(5678);
                var mic = Canary(4321);
                Require(session.TrySubmit(ProbeAudioSource.System, system), "start peer worker");
                Require(session.TrySubmit(ProbeAudioSource.Mic, mic), "start failing worker");
                Require(systemCancelled.Wait(TestTimeout), "failure cancels peer");
                Require(session.State == ProbeSessionState.Failed && session.FailureCode == "recognition_failed",
                    "terminal sanitized failure");
                ProbeSessionResult result;
                Require(!session.TryTakeResult(ProbeAudioSource.System, out result), "failed peer not delivered");
                session.Stop();
                Require(system.Count == 0 && mic.Count == 0, "failure clears both tracks");
            }
        }

        private static void VerifyCleanupFailure(bool pause)
        {
            using (var started = new CountdownEvent(2))
            using (var peerCancelled = new ManualResetEventSlim())
            using (var releasePeer = new ManualResetEventSlim())
            {
                var session = new ProbeSession((source, track, token) =>
                {
                    started.Signal();
                    Require(token.WaitHandle.WaitOne(TestTimeout), "cleanup test cancellation");
                    if (source == ProbeAudioSource.Mic)
                        throw new WhisperPipeException("cleanup_failed");
                    peerCancelled.Set();
                    Require(releasePeer.Wait(TestTimeout), "cleanup test peer released");
                    return "late";
                });
                session.Start();
                Require(session.TrySubmit(ProbeAudioSource.Mic, Canary(1234)), "submit cleanup failure");
                Require(session.TrySubmit(ProbeAudioSource.System, Canary(5678)), "submit cleanup peer");
                Require(started.Wait(TestTimeout), "cleanup workers started");
                var transition = Task.Run(() => CleanupFailureCode(() =>
                {
                    if (pause) session.Pause();
                    else session.Stop();
                }));
                try
                {
                    Require(peerCancelled.Wait(TestTimeout), "cleanup failure cancels peer");
                    Require(!transition.IsCompleted, "failed transition still waits for peer");
                }
                finally
                {
                    releasePeer.Set();
                }
                Require(transition.Wait(TestTimeout) && transition.Result == "cleanup_failed",
                    "transition reports cleanup failure rather than success");
                Require(session.State == ProbeSessionState.Failed && session.FailureCode == "cleanup_failed",
                    "cleanup failure is terminal and retained");
                Require(CleanupFailureCode(session.Stop) == "cleanup_failed", "repeated stop preserves failure");
            }
        }

        private static string CleanupFailureCode(Action transition)
        {
            try
            {
                transition();
                return null;
            }
            catch (WhisperPipeException error)
            {
                return error.Code;
            }
        }

        private static ProbeSessionResult Take(ProbeSession session, ProbeAudioSource source)
        {
            ProbeSessionResult result = null;
            Require(SpinWait.SpinUntil(() => session.TryTakeResult(source, out result), TestTimeout), "result delivered");
            return result;
        }

        private static PcmTrack Canary(short sample)
        {
            var track = new PcmTrack(new MixFormat(16000, 1, 16, false), 1);
            track.Append(BitConverter.GetBytes(sample), 1, false);
            return track;
        }

        private static void Require(bool condition, string label)
        {
            if (!condition)
                throw new InvalidOperationException(label);
        }
    }
}
#endif
