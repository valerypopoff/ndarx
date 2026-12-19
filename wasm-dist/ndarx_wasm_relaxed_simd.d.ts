/* tslint:disable */
/* eslint-disable */

export class DenseSource {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
}

export class NdArray {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    addInPlace(other: NdArray): void;
    addScalarInPlace(scalar: number): void;
    argmaxAll(): number;
    argmaxAxis(axis: any, keepdims?: boolean | null): NdArray;
    argminAll(): number;
    argminAxis(axis: any, keepdims?: boolean | null): NdArray;
    astype(dtype: string): NdArray;
    booleanMask(mask: NdArray): NdArray;
    /**
     * Broadcast to a target shape as a shared, read-only view.
     */
    broadcastTo(shape: Float64Array): NdArray;
    bufferPtr(): number;
    clip(a_min?: number | null, a_max?: number | null): NdArray;
    copy(): NdArray;
    cumprod(axis?: number | null): NdArray;
    cumprodInto(output: NdArray, axis?: number | null): boolean;
    cumsum(axis?: number | null): NdArray;
    cumsumInto(output: NdArray, axis?: number | null): boolean;
    divideInPlace(other: NdArray): void;
    divideScalarInPlace(scalar: number): void;
    filterRows(mask: NdArray, columns?: Float64Array | null): NdArray;
    flatten(): NdArray;
    getItem(index_str: string): NdArray;
    getItemSpecs(specs: any): NdArray;
    indexAxis(axis: number, index: number): NdArray;
    item(indices: Float64Array): number;
    joinInput(allow_rows: boolean): NdArray;
    maxAll(): number;
    maxAxis(axis: any, keepdims?: boolean | null): NdArray;
    mayShareMemory(other: NdArray): boolean;
    meanAll(): number;
    meanAxis(axis: any, keepdims?: boolean | null): NdArray;
    medianAll(): number;
    /**
     * Fetch immutable array metadata in one Wasm boundary crossing.
     */
    metadata(): any;
    minAll(): number;
    minAxis(axis: any, keepdims?: boolean | null): NdArray;
    /**
     * Move source axis/axes to destination positions. Returns a shared view.
     */
    moveAxis(source: any, destination: any): NdArray;
    multiplyInPlace(other: NdArray): void;
    multiplyScalarInPlace(scalar: number): void;
    nanmaxAll(): number;
    nanmaxAxis(axis: any, keepdims?: boolean | null): NdArray;
    nanmeanAll(): number;
    nanmeanAxis(axis: any, keepdims?: boolean | null): NdArray;
    nanminAll(): number;
    nanminAxis(axis: any, keepdims?: boolean | null): NdArray;
    nansumAll(): number;
    nansumAxis(axis: any, keepdims?: boolean | null): NdArray;
    prodAll(): number;
    prodAxis(axis: any, keepdims?: boolean | null): NdArray;
    reshape(shape: Float64Array): NdArray;
    setBooleanMaskScalar(mask: NdArray, value: number): void;
    setItemScalar(indices: Float64Array, value: number): void;
    setSliceArray(index_str: string, source: NdArray): void;
    setSliceScalar(index_str: string, value: number): void;
    shapeStr(): string;
    sharesMemory(other: NdArray): boolean;
    sliceAxis(axis: number, start?: number | null, stop?: number | null, step?: number | null): NdArray;
    stdAll(ddof?: number | null): number;
    stdAxis(axis: number, ddof?: number | null, keepdims?: boolean | null): NdArray;
    subtractInPlace(other: NdArray): void;
    subtractScalarInPlace(scalar: number): void;
    sumAll(): number;
    sumAxis(axis: any, keepdims?: boolean | null): NdArray;
    /**
     * Swap two axes. Returns a shared view.
     */
    swapAxes(axis1: number, axis2: number): NdArray;
    take(indices: Float64Array, axis: number): NdArray;
    /**
     * Independent JS copy, not a view into growable Wasm memory.
     */
    toF32TypedArray(): Float32Array;
    toF64Array(): Array<any>;
    /**
     * Return an owned JS copy rather than a view into growable Wasm memory.
     */
    toF64TypedArray(): Float64Array;
    /**
     * Fill a fresh host allocation. Keep the same snapshot boundary as
     * toF64TypedArray when another handle can mutate the source.
     */
    toF64TypedArrayInto(output: Float64Array): void;
    toString(): string;
    toUint8ClampedArray(): Uint8ClampedArray;
    tolistFlat(): Array<any>;
    /**
     * Transpose with an explicit axis permutation. Returns a shared view.
     */
    transposeAxes(axes: Float64Array): NdArray;
    varAll(ddof?: number | null): number;
    varAxis(axis: number, ddof?: number | null, keepdims?: boolean | null): NdArray;
    readonly T: NdArray;
    readonly dtype: string;
    readonly isCContiguous: boolean;
    readonly isFContiguous: boolean;
    readonly isView: boolean;
    readonly itemSize: number;
    readonly nbytes: number;
    readonly ndim: number;
    readonly shape: Array<any>;
    readonly size: number;
    readonly strides: Array<any>;
}

/**
 * Internal provenance diagnostic consumed by the TypeScript loader.
 */
export function __ndarxBuildIdentity(): string | undefined;

export function abs(a: NdArray): NdArray;

export function absInto(a: NdArray, out: NdArray): void;

export function add(a: NdArray, b: NdArray): NdArray;

export function addInto(a: NdArray, b: NdArray, out: NdArray): void;

export function addScalar(a: NdArray, scalar: number): NdArray;

export function addScalarLeft(scalar: number, b: NdArray): NdArray;

export function arange(start_or_stop: number, stop?: number | null, step?: number | null, dtype?: string | null): NdArray;

export function argsort(a: NdArray, axis?: number | null): NdArray;

export function array(data: Float64Array, shape: Float64Array, dtype?: string | null): NdArray;

export function clipArray(a: NdArray, a_min?: number | null, a_max?: number | null): NdArray;

export function concatenate(arrays: NdArray[], axis?: number | null): NdArray;

/**
 * wasm-bindgen gives this call its own allocation. Apply row operations
 * there, preserving both IEEE rounding steps, then transfer it into core.
 * A reduction or Gram product drops the large owner before returning.
 */
export function denseFloat64(data: Float64Array, width: number, center: Float64Array, scale: Float64Array, operation: string, ddof: number, keepdims: boolean): NdArray;

export function denseRead(source: DenseSource, operation: string, ddof: number, keepdims: boolean): NdArray;

export function denseSnapshot(source: DenseSource): Float64Array;

export function denseSource(data: Float64Array, shape: Float64Array): DenseSource;

export function diag(a: NdArray, k?: number | null): NdArray;

export function divide(a: NdArray, b: NdArray): NdArray;

export function divideInto(a: NdArray, b: NdArray, out: NdArray): void;

export function divideScalar(a: NdArray, scalar: number): NdArray;

export function divideScalarLeft(scalar: number, b: NdArray): NdArray;

export function dot(a: NdArray, b: NdArray): NdArray;

export function empty(shape: Float64Array, dtype?: string | null): NdArray;

export function equal(a: NdArray, b: NdArray): NdArray;

export function exp(a: NdArray): NdArray;

export function expInto(a: NdArray, out: NdArray): void;

export function eye(n: number, m?: number | null, k?: number | null, dtype?: string | null): NdArray;

export function filterRealFrame(samples: Float64Array, gain: NdArray, output: Float64Array): void;

export function fourierTransform(real: NdArray, imag: NdArray, complex: boolean, inverse: boolean): NdArray[];

export function fromFloat32Array(data: Float32Array, shape: Float64Array): NdArray;

export function fromFloat64Array(data: Float64Array, shape: Float64Array): NdArray;

export function fromInt32Array(data: Int32Array, shape: Float64Array): NdArray;

export function fromUint8Array(data: Uint8Array, shape: Float64Array, single: boolean): NdArray;

export function full(shape: Float64Array, fill_value: number, dtype?: string | null): NdArray;

export function greater(a: NdArray, b: NdArray): NdArray;

export function greaterEqual(a: NdArray, b: NdArray): NdArray;

export function hstack(arrays: NdArray[]): NdArray;

export function inverseRealSpectrum(real: NdArray, imag: NdArray, length: number): NdArray;

export function less(a: NdArray, b: NdArray): NdArray;

export function lessEqual(a: NdArray, b: NdArray): NdArray;

export function linalgCholesky(a: NdArray): NdArray;

export function linalgCorrcoef(a: NdArray): NdArray;

export function linalgCov(a: NdArray): NdArray;

export function linalgDet(a: NdArray): number;

export function linalgEigvalsComplex(a: NdArray): NdArray[];

export function linalgInv(a: NdArray): NdArray;

export function linalgLstsq(a: NdArray, b: NdArray): NdArray;

export function linalgMatrixRank(a: NdArray, tol?: number | null): number;

export function linalgNorm(a: NdArray, ord?: string | null): number;

export function linalgPinv(a: NdArray): NdArray;

export function linalgQr(a: NdArray): NdArray[];

export function linalgSolve(a: NdArray, b: NdArray): NdArray;

export function linalgSvd(a: NdArray): NdArray[];

export function linearPercentile(a: NdArray, levels: Float64Array, axis: number, keep: boolean, list: boolean): NdArray;

export function linspace(start: number, stop: number, num?: number | null, dtype?: string | null): NdArray;

export function log(a: NdArray): NdArray;

export function logInto(a: NdArray, out: NdArray): void;

export function matmul(a: NdArray, b: NdArray): NdArray;

export function matmulUint8(data: Uint8Array, rows: number, weights: NdArray): NdArray;

export function matmulUint8Clamped(data: Uint8Array, rows: number, weights: NdArray): Uint8ClampedArray;

export function multiply(a: NdArray, b: NdArray): NdArray;

export function multiplyInto(a: NdArray, b: NdArray, out: NdArray): void;

export function multiplyScalar(a: NdArray, scalar: number): NdArray;

export function multiplyScalarLeft(scalar: number, b: NdArray): NdArray;

export function negative(a: NdArray): NdArray;

export function negativeInto(a: NdArray, out: NdArray): void;

export function notEqual(a: NdArray, b: NdArray): NdArray;

export function ones(shape: Float64Array, dtype?: string | null): NdArray;

export function percentileVector(values: Float64Array, levels: Float64Array, keep: boolean, list: boolean): NdArray;

export function power(a: NdArray, b: NdArray): NdArray;

export function powerScalar(a: NdArray, scalar: number): NdArray;

export function powerScalarLeft(scalar: number, b: NdArray): NdArray;

export function realSpectrum(real: NdArray): NdArray[];

export function scalarVector(data: Float64Array, ops: string, scalars: Float64Array): Float64Array;

export function scalarVectorInto(data: Float64Array, ops: string, scalars: Float64Array, output: Float64Array): void;

export function searchsorted(a: NdArray, v: NdArray, side?: string | null): NdArray;

export function sort(a: NdArray, axis?: number | null): NdArray;

export function split(a: NdArray, indices: Float64Array, axis?: number | null): NdArray[];

export function splitEqual(a: NdArray, sections: number, axis?: number | null): NdArray[];

export function sqrt(a: NdArray): NdArray;

export function sqrtInto(a: NdArray, out: NdArray): void;

export function stack(arrays: NdArray[], axis?: number | null): NdArray;

export function subtract(a: NdArray, b: NdArray): NdArray;

export function subtractInto(a: NdArray, b: NdArray, out: NdArray): void;

export function subtractScalar(a: NdArray, scalar: number): NdArray;

export function subtractScalarLeft(scalar: number, b: NdArray): NdArray;

export function tril(a: NdArray, k?: number | null): NdArray;

export function triu(a: NdArray, k?: number | null): NdArray;

export function vstack(arrays: NdArray[]): NdArray;

export function where(condition: NdArray, x: NdArray, y: NdArray): NdArray;

export function zeros(shape: Float64Array, dtype?: string | null): NdArray;
