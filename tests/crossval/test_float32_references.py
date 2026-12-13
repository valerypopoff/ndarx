"""Regression cases from the Linux fixture failure in run 49105615890."""

import unittest
from unittest.mock import patch

import numpy as np

from generate_crossval import float32_binary


class Float32ReferenceTests(unittest.TestCase):
    def test_power_rounds_the_weak_operand_before_evaluation(self):
        # The hosted power differed by one Float32 step from the frozen value.
        base = np.array([2], dtype=np.float32)
        hosted = np.array([2.1435468196868896], dtype=np.float32)
        with patch.object(np, "power", return_value=hosted) as power:
            result = float32_binary("power", base, 1.1)
            power.assert_called_once_with(base, 1.1)
        self.assertEqual(result.dtype, np.float32)
        self.assertEqual(result.item(), 2.1435470581054688)

    def test_power_rejects_two_steps_even_inside_normal_tolerance(self):
        base = np.array([2], dtype=np.float32)
        two_steps = np.array([2.1435465812683105], dtype=np.float32)
        with patch.object(np, "power", return_value=two_steps), self.assertRaises(AssertionError):
            float32_binary("power", base, 1.1)

    def test_matmul_rounds_each_float32_product_and_sum(self):
        # First row and column of seed71009_matmul_1 after the transpose.
        a = np.array([[2.6831092834472656, -1.8987820148468018, 0.1116727665066719]], dtype=np.float32)
        b = np.array([[1.6021978855133057, 2.519012451171875, 1.9273903369903564]], dtype=np.float32).T
        hosted = np.array([[-0.2689465284347534]], dtype=np.float32)
        with patch.object(np, "matmul", return_value=hosted) as matmul:
            result = float32_binary("matmul", a, b)
            matmul.assert_called_once_with(a, b)
        self.assertEqual(result.dtype, np.float32)
        self.assertEqual(result.item(), -0.2689462900161743)

    def test_matmul_rejects_host_disagreement_before_serialization(self):
        a = np.zeros((1, 1), dtype=np.float32)
        for invalid in (np.array([[0.0]], dtype=np.float64), np.zeros((1,), dtype=np.float32),
                        *[np.array([[v]], dtype=np.float32) for v in (-0.0, 0.01, np.nan, np.inf)]):
            with self.subTest(invalid=invalid), patch.object(np, "matmul", return_value=invalid):
                with self.assertRaises(AssertionError):
                    float32_binary("matmul", a, a)


if __name__ == "__main__":
    unittest.main()
