import unittest

from simulate_gate import HOLD, WINDOW, analyze, gate


class GateTests(unittest.TestCase):
    def test_preserves_length_and_silent_system_passes_mic(self):
        mic = [12] * (WINDOW + 3)
        result, mask = gate(mic, [0] * len(mic))
        self.assertEqual(result, mic)
        self.assertFalse(any(mask))

    def test_blocks_only_copy_and_reopens_after_hold(self):
        mic = [7] * (WINDOW * (HOLD + 3))
        system = [200] * WINDOW + [0] * (len(mic) - WINDOW)
        original = mic[:]
        result, mask = gate(mic, system)
        self.assertEqual(mic, original)
        self.assertEqual(result[:WINDOW * (HOLD + 1)], [0] * (WINDOW * (HOLD + 1)))
        self.assertEqual(result[WINDOW * (HOLD + 1):], mic[WINDOW * (HOLD + 1):])
        self.assertEqual(sum(mask), WINDOW * (HOLD + 1))

    def test_reports_overlapping_mic_and_delayed_echo_energy(self):
        mic = [100] * (WINDOW * 40)
        system = [400] * WINDOW + [0] * (WINDOW * 39)
        report = analyze(mic, system)
        self.assertEqual(report['frames'], len(mic))
        self.assertEqual(report['echoEnergyMuted'], report['echoEnergyTotal'])
        self.assertGreater(report['micEnergyMuted'], 0)
        self.assertLess(report['micEnergyMuted'], report['micEnergyTotal'])

    def test_rejects_bad_lengths(self):
        for a, b in [([], []), ([1], [])]:
            with self.assertRaises(ValueError):
                gate(a, b)


if __name__ == '__main__':
    unittest.main()
