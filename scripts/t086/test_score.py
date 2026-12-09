import unittest

from score import score


class ScoreTest(unittest.TestCase):
    def setUp(self):
        self.reference = {"durationMs": 320, "turns": [
            {"speaker": "caio", "startMs": 0, "endMs": 160},
            {"speaker": "bia", "startMs": 80, "endMs": 240},
        ]}
        # Labels are intentionally reversed: global matching must recover them.
        probabilities = [[0, 1, 0, 0], [1, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 0]]
        self.model = {"frames": [{"frame": i, "received": 1 + i * .08, "probabilities": p} for i, p in enumerate(probabilities)],
                      "cpuSeconds": 1, "wallSeconds": 2, "peakRssBytes": 10, "resultCount": 1}
        self.baseline = {"cpuSeconds": .1, "wallSeconds": 2, "peakRssBytes": 5, "resultCount": 1}

    def test_perfect_overlap_and_one_speaker_control(self):
        result = score(self.reference, self.model, self.baseline)
        self.assertEqual({0: "bia", 1: "caio"}, result["mapping"])
        self.assertEqual(320, result["model"]["referenceMs"])
        self.assertEqual(0, result["model"]["overlapErrorMs"])
        self.assertEqual(0, result["model"]["confusionMs"])
        self.assertEqual(80, result["baseline"]["missMs"])
        self.assertEqual(80, result["baseline"]["confusionMs"])
        self.assertAlmostEqual(.96, result["latencyP95Seconds"])

    def test_missing_or_duplicate_frames_rejected(self):
        self.model["frames"].pop()
        with self.assertRaises(ValueError):
            score(self.reference, self.model, self.baseline)
        self.model["frames"].append(self.model["frames"][0])
        with self.assertRaises(ValueError):
            score(self.reference, self.model, self.baseline)

    def test_false_alarm_and_overlap_miss_are_counted(self):
        self.model["frames"][1]["probabilities"] = [0, 1, 0, 0]
        self.model["frames"][3]["probabilities"] = [0, 0, 1, 0]
        result = score(self.reference, self.model, self.baseline)["model"]
        self.assertEqual(80, result["missMs"])
        self.assertEqual(80, result["falseMs"])
        self.assertEqual(80, result["overlapErrorMs"])


if __name__ == "__main__":
    unittest.main()
