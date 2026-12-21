use std::fmt;

/// Data type enumeration matching NumPy 2.x dtype system.
///
/// Covers all numeric types needed for Tier 1–3 compatibility.
/// NEP 50 promotion rules are implemented via the `promote` function.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum DType {
    Bool = 0,
    Int8 = 1,
    Int16 = 2,
    Int32 = 3,
    Int64 = 4,
    Uint8 = 5,
    Uint16 = 6,
    Uint32 = 7,
    Uint64 = 8,
    Float16 = 9,
    Float32 = 10,
    Float64 = 11,
    Complex64 = 12,
    Complex128 = 13,
}

/// Total number of DType variants for lookup table indexing.
const DTYPE_COUNT: usize = 14;

impl DType {
    /// Size of a single element in bytes.
    pub const fn itemsize(self) -> usize {
        match self {
            DType::Bool => 1,
            DType::Int8 => 1,
            DType::Int16 => 2,
            DType::Int32 => 4,
            DType::Int64 => 8,
            DType::Uint8 => 1,
            DType::Uint16 => 2,
            DType::Uint32 => 4,
            DType::Uint64 => 8,
            DType::Float16 => 2,
            DType::Float32 => 4,
            DType::Float64 => 8,
            DType::Complex64 => 8,
            DType::Complex128 => 16,
        }
    }

    /// NumPy-compatible dtype string identifier.
    pub const fn str_code(self) -> &'static str {
        match self {
            DType::Bool => "bool",
            DType::Int8 => "int8",
            DType::Int16 => "int16",
            DType::Int32 => "int32",
            DType::Int64 => "int64",
            DType::Uint8 => "uint8",
            DType::Uint16 => "uint16",
            DType::Uint32 => "uint32",
            DType::Uint64 => "uint64",
            DType::Float16 => "float16",
            DType::Float32 => "float32",
            DType::Float64 => "float64",
            DType::Complex64 => "complex64",
            DType::Complex128 => "complex128",
        }
    }

    /// NumPy single-character type code.
    pub const fn char_code(self) -> char {
        match self {
            DType::Bool => '?',
            DType::Int8 => 'b',
            DType::Int16 => 'h',
            DType::Int32 => 'i',
            DType::Int64 => 'l',
            DType::Uint8 => 'B',
            DType::Uint16 => 'H',
            DType::Uint32 => 'I',
            DType::Uint64 => 'L',
            DType::Float16 => 'e',
            DType::Float32 => 'f',
            DType::Float64 => 'd',
            DType::Complex64 => 'F',
            DType::Complex128 => 'D',
        }
    }

    /// Parse a dtype from a string (NumPy-compatible names).
    pub fn from_str_code(s: &str) -> Option<DType> {
        match s {
            "bool" | "?" => Some(DType::Bool),
            "int8" | "i1" | "b" => Some(DType::Int8),
            "int16" | "i2" | "h" => Some(DType::Int16),
            "int32" | "i4" | "i" => Some(DType::Int32),
            "int64" | "i8" | "l" => Some(DType::Int64),
            "uint8" | "u1" | "B" => Some(DType::Uint8),
            "uint16" | "u2" | "H" => Some(DType::Uint16),
            "uint32" | "u4" | "I" => Some(DType::Uint32),
            "uint64" | "u8" | "L" => Some(DType::Uint64),
            "float16" | "f2" | "e" => Some(DType::Float16),
            "float32" | "f4" | "f" => Some(DType::Float32),
            "float64" | "f8" | "d" | "float" => Some(DType::Float64),
            "complex64" | "c8" | "F" => Some(DType::Complex64),
            "complex128" | "c16" | "D" | "complex" => Some(DType::Complex128),
            _ => None,
        }
    }

    /// Whether this is an integer type (signed or unsigned).
    pub const fn is_integer(self) -> bool {
        matches!(
            self,
            DType::Int8
                | DType::Int16
                | DType::Int32
                | DType::Int64
                | DType::Uint8
                | DType::Uint16
                | DType::Uint32
                | DType::Uint64
        )
    }

    /// Whether this is a signed integer type.
    pub const fn is_signed_integer(self) -> bool {
        matches!(
            self,
            DType::Int8 | DType::Int16 | DType::Int32 | DType::Int64
        )
    }

    /// Whether this is an unsigned integer type.
    pub const fn is_unsigned_integer(self) -> bool {
        matches!(
            self,
            DType::Uint8 | DType::Uint16 | DType::Uint32 | DType::Uint64
        )
    }

    /// Whether this is a floating-point type.
    pub const fn is_float(self) -> bool {
        matches!(self, DType::Float16 | DType::Float32 | DType::Float64)
    }

    /// Whether this is a complex type.
    pub const fn is_complex(self) -> bool {
        matches!(self, DType::Complex64 | DType::Complex128)
    }

    /// Whether this is a boolean type.
    pub const fn is_bool(self) -> bool {
        matches!(self, DType::Bool)
    }

    /// Whether this is a numeric type (not bool).
    pub const fn is_numeric(self) -> bool {
        !matches!(self, DType::Bool)
    }

    /// Index into the promotion lookup table.
    const fn table_index(self) -> usize {
        self as u8 as usize
    }

    /// All DType variants in order.
    pub const ALL: [DType; DTYPE_COUNT] = [
        DType::Bool,
        DType::Int8,
        DType::Int16,
        DType::Int32,
        DType::Int64,
        DType::Uint8,
        DType::Uint16,
        DType::Uint32,
        DType::Uint64,
        DType::Float16,
        DType::Float32,
        DType::Float64,
        DType::Complex64,
        DType::Complex128,
    ];
}

impl fmt::Display for DType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.str_code())
    }
}

// ---------------------------------------------------------------------------
// NEP 50 Type Promotion (NumPy >=2.0)
// ---------------------------------------------------------------------------
//
// Under NEP 50, type promotion is purely dtype-based — no value inspection.
// The table below encodes the result of `np.result_type(dt1, dt2)` for all
// pairs. This matches NumPy 2.1's actual behavior.
//
// Key rules:
// - bool promotes to anything
// - signed + unsigned integer: result is signed with enough bits, or float64
//   if no signed type is wide enough (e.g., int64 + uint64 -> float64)
// - any float + any integer -> the float type (or wider float)
// - any complex + anything -> complex of sufficient width

/// NEP 50 array-array dtype promotion.
///
/// Returns the result dtype when combining two arrays with the given dtypes.
/// This follows NumPy >=2.0 rules (no value-based casting).
pub fn promote(a: DType, b: DType) -> DType {
    PROMOTION_TABLE[a.table_index()][b.table_index()]
}

/// Resolve the "weak scalar" dtype for a JS `number` interacting with an array dtype.
///
/// JS has a single `number` type (float64). Under our adaptation of NEP 50,
/// a weak scalar only forces promotion when its *category* is strictly higher
/// than the array dtype's category in the hierarchy: bool < integer < float < complex.
///
/// - If scalar category ≤ array category → result is `array_dtype` (weak scalar is absorbed)
/// - If scalar category > array category → result is the default dtype for that category
///   (integer → Int64, float → Float64)
/// - BigInt is always int64 (handled separately at the JS layer)
pub fn promote_scalar_number(array_dtype: DType, number_is_exact_integer: bool) -> DType {
    let array_cat = dtype_category(array_dtype);
    // JS integer-like number → weak integer (category 1)
    // JS fractional number   → weak float   (category 2)
    let scalar_cat: u8 = if number_is_exact_integer { 1 } else { 2 };

    if scalar_cat <= array_cat {
        // Weak scalar doesn't upcast — result keeps the array dtype
        array_dtype
    } else {
        // Scalar category is higher — use the default concrete dtype for that category
        if number_is_exact_integer {
            DType::Int64
        } else {
            DType::Float64
        }
    }
}

/// Whether a JavaScript `number` can participate as a weak integer scalar.
///
/// JavaScript numbers are IEEE-754 doubles, so integral values outside the
/// inclusive `Number.MIN_SAFE_INTEGER..=Number.MAX_SAFE_INTEGER` range do not
/// carry an exact integer identity. Keep this rule in the core so native and
/// Wasm adapters cannot classify the same scalar differently.
#[inline]
pub fn is_safe_integer_scalar(value: f64) -> bool {
    const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
    value.is_finite() && value.fract() == 0.0 && value.abs() <= MAX_SAFE_INTEGER
}

/// Returns a numeric category for the dtype hierarchy: bool(0) < integer(1) < float(2) < complex(3).
fn dtype_category(dt: DType) -> u8 {
    if dt == DType::Bool {
        0
    } else if dt.is_integer() {
        1
    } else if dt.is_float() {
        2
    } else {
        // complex
        3
    }
}

// NEP 50 promotion lookup table [row_dtype][col_dtype] -> result_dtype
// Generated to match NumPy 2.1 `np.result_type()` for all dtype pairs.
//
// Encoding: rows and columns follow DType repr order:
//   Bool=0, Int8=1, Int16=2, Int32=3, Int64=4,
//   Uint8=5, Uint16=6, Uint32=7, Uint64=8,
//   Float16=9, Float32=10, Float64=11, Complex64=12, Complex128=13
use DType::*;

#[rustfmt::skip]
const PROMOTION_TABLE: [[DType; DTYPE_COUNT]; DTYPE_COUNT] = [
    //                Bool      Int8      Int16     Int32     Int64     Uint8     Uint16    Uint32    Uint64    Float16   Float32   Float64   Complex64 Complex128
    /* Bool     */ [  Bool,     Int8,     Int16,    Int32,    Int64,    Uint8,    Uint16,   Uint32,   Uint64,   Float16,  Float32,  Float64,  Complex64, Complex128 ],
    /* Int8     */ [  Int8,     Int8,     Int16,    Int32,    Int64,    Int16,    Int32,    Int64,    Float64,  Float16,  Float32,  Float64,  Complex64, Complex128 ],
    /* Int16    */ [  Int16,    Int16,    Int16,    Int32,    Int64,    Int16,    Int32,    Int64,    Float64,  Float32,  Float32,  Float64,  Complex64, Complex128 ],
    /* Int32    */ [  Int32,    Int32,    Int32,    Int32,    Int64,    Int32,    Int32,    Int64,    Float64,  Float64,  Float64,  Float64,  Complex128,Complex128 ],
    /* Int64    */ [  Int64,    Int64,    Int64,    Int64,    Int64,    Int64,    Int64,    Int64,    Float64,  Float64,  Float64,  Float64,  Complex128,Complex128 ],
    /* Uint8    */ [  Uint8,    Int16,    Int16,    Int32,    Int64,    Uint8,    Uint16,   Uint32,   Uint64,   Float16,  Float32,  Float64,  Complex64, Complex128 ],
    /* Uint16   */ [  Uint16,   Int32,    Int32,    Int32,    Int64,    Uint16,   Uint16,   Uint32,   Uint64,   Float32,  Float32,  Float64,  Complex64, Complex128 ],
    /* Uint32   */ [  Uint32,   Int64,    Int64,    Int64,    Int64,    Uint32,   Uint32,   Uint32,   Uint64,   Float64,  Float64,  Float64,  Complex128,Complex128 ],
    /* Uint64   */ [  Uint64,   Float64,  Float64,  Float64,  Float64,  Uint64,   Uint64,   Uint64,   Uint64,   Float64,  Float64,  Float64,  Complex128,Complex128 ],
    /* Float16  */ [  Float16,  Float16,  Float32,  Float64,  Float64,  Float16,  Float32,  Float64,  Float64,  Float16,  Float32,  Float64,  Complex64, Complex128 ],
    /* Float32  */ [  Float32,  Float32,  Float32,  Float64,  Float64,  Float32,  Float32,  Float64,  Float64,  Float32,  Float32,  Float64,  Complex64, Complex128 ],
    /* Float64  */ [  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Float64,  Complex128,Complex128 ],
    /* Complex64*/ [  Complex64,Complex64,Complex64,Complex128,Complex128,Complex64,Complex64,Complex128,Complex128,Complex64,Complex64,Complex128,Complex64,Complex128 ],
    /* Complex128*/[  Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128,Complex128 ],
];

// ---------------------------------------------------------------------------
// Wrapping integer casts (NumPy-compatible overflow semantics)
// ---------------------------------------------------------------------------

/// Cast f64 → unsigned integer with NumPy-style wrapping (modular arithmetic).
/// Non-finite values map to 0.
#[inline]
pub fn wrap_unsigned_from_f64(val: f64, bits: u32) -> u64 {
    if bits == 0 {
        return 0;
    }
    if !val.is_finite() {
        return 0;
    }

    let modulus = 2f64.powi(bits as i32);
    let mut wrapped = val.trunc() % modulus;
    if wrapped < 0.0 {
        wrapped += modulus;
    }

    if bits == 64 {
        wrapped as u64
    } else {
        let mask = (1u64 << bits) - 1;
        (wrapped as u64) & mask
    }
}

/// Cast f64 → signed integer with NumPy-style wrapping (two's complement).
/// Non-finite values map to 0.
#[inline]
pub fn wrap_signed_from_f64(val: f64, bits: u32) -> i64 {
    if bits == 64 {
        return wrap_unsigned_from_f64(val, 64) as i64;
    }
    let u = wrap_unsigned_from_f64(val, bits);
    let sign_bit = 1u64 << (bits - 1);
    if (u & sign_bit) == 0 {
        u as i64
    } else {
        let extend_mask = !((1u64 << bits) - 1);
        (u | extend_mask) as i64
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn test_itemsize() {
        assert_eq!(DType::Bool.itemsize(), 1);
        assert_eq!(DType::Float64.itemsize(), 8);
        assert_eq!(DType::Complex128.itemsize(), 16);
        assert_eq!(DType::Float16.itemsize(), 2);
    }

    #[test]
    fn test_str_roundtrip() {
        for dt in DType::ALL {
            let code = dt.str_code();
            let parsed = DType::from_str_code(code);
            assert_eq!(parsed, Some(dt), "roundtrip failed for {code}");
        }
    }

    #[test]
    fn test_promotion_symmetry() {
        for a in DType::ALL {
            for b in DType::ALL {
                assert_eq!(
                    promote(a, b),
                    promote(b, a),
                    "promotion not symmetric for {a:?} x {b:?}"
                );
            }
        }
    }

    #[test]
    fn test_promotion_identity() {
        for dt in DType::ALL {
            assert_eq!(promote(dt, dt), dt, "self-promotion failed for {dt:?}");
        }
    }

    #[test]
    fn test_nep50_int_uint_promotion() {
        // signed + unsigned: result must have enough bits
        assert_eq!(promote(DType::Int8, DType::Uint8), DType::Int16);
        assert_eq!(promote(DType::Int16, DType::Uint16), DType::Int32);
        assert_eq!(promote(DType::Int32, DType::Uint32), DType::Int64);
        // int64 + uint64 -> float64 (no wider signed integer type)
        assert_eq!(promote(DType::Int64, DType::Uint64), DType::Float64);
    }

    #[test]
    fn test_nep50_float_int_promotion() {
        assert_eq!(promote(DType::Float32, DType::Int32), DType::Float64);
        assert_eq!(promote(DType::Float64, DType::Int8), DType::Float64);
        assert_eq!(promote(DType::Float16, DType::Uint8), DType::Float16);
    }

    #[test]
    fn test_nep50_complex_promotion() {
        assert_eq!(promote(DType::Complex64, DType::Float32), DType::Complex64);
        assert_eq!(promote(DType::Complex64, DType::Float64), DType::Complex128);
        assert_eq!(promote(DType::Complex64, DType::Int32), DType::Complex128);
    }

    #[test]
    fn test_bool_promotes_to_anything() {
        for dt in DType::ALL {
            assert_eq!(promote(DType::Bool, dt), dt);
        }
    }

    #[test]
    fn test_weak_scalar_integer_array() {
        // int32 array + integer-like number -> stays int32
        assert_eq!(promote_scalar_number(DType::Int32, true), DType::Int32);
        // int32 array + fractional number -> float64
        assert_eq!(promote_scalar_number(DType::Int32, false), DType::Float64);
    }

    #[test]
    fn test_weak_scalar_float_array() {
        // float32 array + int scalar -> float32 (int category ≤ float category)
        assert_eq!(promote_scalar_number(DType::Float32, true), DType::Float32);
        // float32 array + float scalar -> float32 (same category)
        assert_eq!(promote_scalar_number(DType::Float32, false), DType::Float32);
        // float64 array + any number -> float64
        assert_eq!(promote_scalar_number(DType::Float64, true), DType::Float64);
        assert_eq!(promote_scalar_number(DType::Float64, false), DType::Float64);
        // float16 array + any number -> float16
        assert_eq!(promote_scalar_number(DType::Float16, true), DType::Float16);
        assert_eq!(promote_scalar_number(DType::Float16, false), DType::Float16);
    }

    #[test]
    fn test_weak_scalar_bool_array() {
        // bool array + int scalar -> Int64 (int category > bool category)
        assert_eq!(promote_scalar_number(DType::Bool, true), DType::Int64);
        // bool array + float scalar -> Float64 (float category > bool category)
        assert_eq!(promote_scalar_number(DType::Bool, false), DType::Float64);
    }

    #[test]
    fn test_weak_scalar_complex_array() {
        // complex64 + int scalar -> complex64 (int category ≤ complex category)
        assert_eq!(
            promote_scalar_number(DType::Complex64, true),
            DType::Complex64
        );
        // complex64 + float scalar -> complex64 (float category ≤ complex category)
        assert_eq!(
            promote_scalar_number(DType::Complex64, false),
            DType::Complex64
        );
        // complex128 + any number -> complex128
        assert_eq!(
            promote_scalar_number(DType::Complex128, true),
            DType::Complex128
        );
        assert_eq!(
            promote_scalar_number(DType::Complex128, false),
            DType::Complex128
        );
    }

    #[test]
    fn test_weak_scalar_uint_array() {
        // uint8 array + integer-like number -> stays uint8
        assert_eq!(promote_scalar_number(DType::Uint8, true), DType::Uint8);
        // uint8 array + fractional number -> float64
        assert_eq!(promote_scalar_number(DType::Uint8, false), DType::Float64);
    }

    #[test]
    fn test_safe_integer_scalar_boundaries() {
        assert!(is_safe_integer_scalar(0.0));
        assert!(is_safe_integer_scalar(-0.0));
        assert!(is_safe_integer_scalar(9_007_199_254_740_991.0));
        assert!(is_safe_integer_scalar(-9_007_199_254_740_991.0));
        assert!(!is_safe_integer_scalar(9_007_199_254_740_992.0));
        assert!(!is_safe_integer_scalar(-9_007_199_254_740_992.0));
        assert!(!is_safe_integer_scalar(1.5));
        assert!(!is_safe_integer_scalar(f64::NAN));
        assert!(!is_safe_integer_scalar(f64::INFINITY));
    }

    #[test]
    fn test_char_code_all_dtypes() {
        // Verify all dtypes have a distinct char code
        let codes: Vec<char> = DType::ALL.iter().map(|d| d.char_code()).collect();
        for (i, c1) in codes.iter().enumerate() {
            for (j, c2) in codes.iter().enumerate() {
                if i != j {
                    assert_ne!(
                        c1,
                        c2,
                        "duplicate char code for {:?} and {:?}",
                        DType::ALL[i],
                        DType::ALL[j]
                    );
                }
            }
        }
    }

    #[test]
    fn test_dtype_classification() {
        assert!(DType::Int32.is_integer());
        assert!(DType::Int32.is_signed_integer());
        assert!(!DType::Int32.is_unsigned_integer());
        assert!(!DType::Int32.is_float());
        assert!(!DType::Int32.is_complex());
        assert!(DType::Int32.is_numeric());

        assert!(DType::Uint16.is_integer());
        assert!(DType::Uint16.is_unsigned_integer());
        assert!(!DType::Uint16.is_signed_integer());

        assert!(DType::Float32.is_float());
        assert!(!DType::Float32.is_integer());

        assert!(DType::Complex128.is_complex());
        assert!(!DType::Complex128.is_float());

        assert!(!DType::Bool.is_numeric());
        assert!(!DType::Bool.is_integer());
        assert!(DType::Bool.is_bool());
        assert!(!DType::Float64.is_bool());
    }

    #[test]
    fn test_dtype_display() {
        assert_eq!(format!("{}", DType::Float64), "float64");
        assert_eq!(format!("{}", DType::Bool), "bool");
        assert_eq!(format!("{}", DType::Complex128), "complex128");
    }

    #[test]
    fn test_from_str_code_aliases() {
        // Test various aliases
        assert_eq!(DType::from_str_code("i4"), Some(DType::Int32));
        assert_eq!(DType::from_str_code("f8"), Some(DType::Float64));
        assert_eq!(DType::from_str_code("float"), Some(DType::Float64));
        assert_eq!(DType::from_str_code("complex"), Some(DType::Complex128));
        assert_eq!(DType::from_str_code("u1"), Some(DType::Uint8));
        assert_eq!(DType::from_str_code("?"), Some(DType::Bool));
    }

    #[test]
    fn test_from_str_code_unknown() {
        assert_eq!(DType::from_str_code("float128"), None);
        assert_eq!(DType::from_str_code(""), None);
        assert_eq!(DType::from_str_code("garbage"), None);
    }
}
