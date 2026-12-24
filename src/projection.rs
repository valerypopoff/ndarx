//! Fixed-width centered projections. Each row stays in registers or on
//! the stack. Vectorize across outputs, never across the dot product.
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[inline]
fn add<const N: usize>(a: [f64; N], b: [f64; N]) -> [f64; N] {
    std::array::from_fn(|j| a[j] + b[j])
}

// Match the 8192-row block, 128-row leaf and eight-lane tree in
// core/accumulation.rs, including the sequential tail after each leaf.
fn tree<const F: usize, const N: usize>(
    rows: &[[f64; F]],
    means: &[f64; F],
    weights: &[[f64; N]; F],
) -> [f64; N] {
    if rows.len() > 128 {
        let (left, right) = rows.split_at(rows.len() / 16 * 8);
        return add(tree(left, means, weights), tree(right, means, weights));
    }
    let square = |row: &[f64; F]| {
        let mut scores = [0.; N];
        for j in 0..F {
            let centered = row[j] - means[j];
            for (score, weight) in scores.iter_mut().zip(&weights[j]) {
                *score += centered * weight;
            }
        }
        scores.map(|v| v * v)
    };
    let mut lanes = [[0.; N]; 8];
    let mut groups = rows.chunks_exact(8);
    for group in &mut groups {
        for (lane, row) in lanes.iter_mut().zip(group) {
            *lane = add(*lane, square(row));
        }
    }
    let [a, b, c, d, e, f, g, h] = lanes;
    let total = add(add(add(a, b), add(c, d)), add(add(e, f), add(g, h)));
    groups
        .remainder()
        .iter()
        .fold(total, |sum, row| add(sum, square(row)))
}

fn totals<const F: usize, const N: usize>(
    data: &[f64],
    means: &[f64],
    weights: &[f64],
) -> Result<Vec<f64>> {
    let (rows, tail) = data.as_chunks::<F>();
    let (matrix, rest) = weights.as_chunks::<N>();
    let (Ok(center), Ok(coefficients)) = (means.try_into(), matrix.try_into()) else {
        return Err(Error::from_reason("Invalid projection dimensions"));
    };
    if rows.is_empty() || !tail.is_empty() || !rest.is_empty() {
        return Err(Error::from_reason("Incomplete projection rows"));
    }
    let mut sum = [0.; N];
    for block in rows.chunks(8192) {
        sum = add(sum, tree::<F, N>(block, center, coefficients));
    }
    Ok(sum.to_vec())
}

#[napi(js_name = "standardizedGramF32")]
pub fn standardized_gram_f32(
    data: Float32Array,
    means: Float32Array,
    scales: Float32Array,
) -> Result<Float32Array> {
    ndarx_core::blas::standardized_gram_f32(&data, &means, &scales)
        .map(Float32Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "centeredProduct")]
pub fn centered_product(
    data: &crate::NdArray,
    center: Float64Array,
    weights: Float64Array,
) -> Result<Float64Array> {
    ndarx_core::blas::centered_product(&data.inner, &center, &weights)
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

// Keep the temporary scores in Rust so the allocator can reuse them on
// the next frame without waiting for V8 to collect an external buffer.
#[napi(js_name = "centeredEnergy")]
pub fn centered_energy(
    data: &crate::NdArray,
    center: Float64Array,
    weights: Float64Array,
) -> Result<Float64Array> {
    ndarx_core::blas::centered_product(&data.inner, &center, &weights)
        .and_then(|scores| {
            ndarx_core::reduce::column_means(&scores, weights.len() / center.len(), true)
        })
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "scoreMeans")]
pub fn score_means(data: Float64Array, width: u32, square: bool) -> Result<Float64Array> {
    ndarx_core::reduce::column_means(&data, width as usize, square)
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "snapshotMeans")]
pub fn snapshot_means(data: &crate::NdArray, square: bool) -> Result<Float64Array> {
    ndarx_core::reduce::snapshot_means(&data.inner, square)
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "projectionSquareSums")]
pub fn projection_square_sums(
    data: Float64Array,
    means: Float64Array,
    weights: Float64Array,
) -> Result<Vec<f64>> {
    match means.len() {
        16 => totals::<16, 32>(&data, &means, &weights),
        32 => totals::<32, 16>(&data, &means, &weights),
        _ => Err(Error::from_reason("Unsupported projection width")),
    }
}

// Separate capability so a facade paired with a 16/32-only addon can
// still use the JS tile path for 64 features.
#[napi(js_name = "projectionSquareSums64")]
pub fn projection_square_sums_64(
    data: Float64Array,
    means: Float64Array,
    weights: Float64Array,
) -> Result<Vec<f64>> {
    totals::<64, 8>(&data, &means, &weights)
}
