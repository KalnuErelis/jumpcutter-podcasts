// SPDX-License-Identifier: AGPL-3.0-or-later
// Adapted from WofWca's Jump Cutter and the local v3 TypeScript detector.
// One instance per AudioWorkletProcessor. The host writes planar f32 samples
// into the buffer returned by allocate() and receives only changes of state.
use std::cell::RefCell;

#[cfg(target_feature = "simd128")]
fn accumulate(prior: f64, x: &[f32]) -> f64 {
    use core::arch::wasm32::*;
    let n = x.len() & !3;
    let mut a = f64x2_splat(0.0);
    let mut b = a;
    for i in (0..n).step_by(4) {
        // SAFETY: i+4 <= x.len(). Each unaligned load reads exactly two f32s.
        // Match the four independent v3 sums and their rounding order.
        let (p, q) = unsafe {
            (
                f64x2_promote_low_f32x4(v128_load64_zero(x.as_ptr().add(i).cast())),
                f64x2_promote_low_f32x4(v128_load64_zero(x.as_ptr().add(i + 2).cast())),
            )
        };
        a = f64x2_add(a, f64x2_mul(p, p));
        b = f64x2_add(b, f64x2_mul(q, q));
    }
    let sum = prior
        + ((f64x2_extract_lane::<0>(a) + f64x2_extract_lane::<1>(a))
            + (f64x2_extract_lane::<0>(b) + f64x2_extract_lane::<1>(b)));
    x[n..]
        .iter()
        .fold(sum, |s, &y| s + f64::from(y) * f64::from(y))
}

#[cfg(not(target_feature = "simd128"))]
fn accumulate(prior: f64, x: &[f32]) -> f64 {
    let (a, r) = x.as_chunks::<4>();
    let mut lanes = [0.; 4];
    for group in a {
        for j in 0..4 {
            let v = group[j] as f64;
            lanes[j] += v * v;
        }
    }
    let sum = prior + ((lanes[0] + lanes[1]) + (lanes[2] + lanes[3]));
    r.iter().fold(sum, |s, &y| s + f64::from(y) * f64::from(y))
}

#[derive(Default)]
struct Detector {
    samples: Vec<f32>,
    history: Vec<(f64, usize)>,
    next: usize,
    rate: f64,
    level: f64,
    floor: f64,
    last: f64,
    edge: f64,
    threshold: f64,
    reference: f64,
    hold: f64,
    adaptive: bool,
    silent: bool,
}
impl Detector {
    #[inline]
    fn push(&mut self, frames: usize, channels: usize, start: usize, end: usize) {
        let e = if channels == 2 {
            let first = accumulate(0., &self.samples[start..end]);
            accumulate(first, &self.samples[start + frames..end + frames])
        } else {
            let mut s = 0.;
            for c in 0..channels {
                s = accumulate(s, &self.samples[c * frames + start..c * frames + end]);
            }
            s
        };
        self.history[self.next] = (e / channels as f64, end - start);
        self.next += 1;
        if self.next == self.history.len() {
            self.next = 0;
        }
    }
    fn measure(&mut self, frames: usize, channels: usize) -> f64 {
        let window = self.history.len();
        // Split a block at the position that will become the window edge.
        // Re-sum only the recent blocks to avoid drift across long episodes.
        let split = frames - window % frames;
        self.push(frames, channels, 0, split);
        if split < frames {
            self.push(frames, channels, split, frames);
        }
        let mut i = self.next;
        let mut left = window;
        let mut e = 0.;
        while left > 0 {
            if i == 0 {
                i = window;
            }
            i -= 1;
            let (v, len) = self.history[i];
            if len == 0 {
                break;
            }
            // A change of quantum size can leave a partial segment at the edge.
            if len > left {
                e += v * (left as f64 / len as f64);
                break;
            }
            e += v;
            left -= len;
        }
        (e / window as f64).sqrt()
    }
    fn tick(&mut self, frames: usize, channels: usize, frame: f64) -> i32 {
        let rms = if frames > 0 && channels > 0 {
            self.measure(frames, channels)
        } else {
            0.
        };
        let valid = frames != 0 && channels != 0 && rms.is_finite();
        self.level = if valid { rms } else { 0. };
        let mut threshold = self.threshold;
        if valid && self.adaptive {
            // Fall to the measured floor immediately. Rise slowly so the first
            // quiet word after a gap is unlikely to be treated as room noise.
            let scale = threshold.min(self.reference.max(rms / 2.));
            self.floor = rms
                .min(self.floor + scale * frames as f64 / (2. * self.rate))
                .min(threshold);
            threshold = threshold.min((self.reference / 16.).max(1.2 * self.floor));
        }
        let sound = !valid || rms >= threshold;
        // The audio clock must not wrap at 2^32 frames.
        let end = frame + frames as f64;
        if sound {
            self.last = end;
        }
        let start = self.last + self.hold;
        let silent = !sound && end >= start;
        if self.silent == silent {
            return 0;
        }
        self.silent = silent;
        self.edge = if silent { frame.max(start) } else { frame };
        // The common case returns 0. Read the edge position only on a transition.
        if silent { 1 } else { -1 }
    }
}
thread_local! {
    static STATE: RefCell<Detector> = RefCell::new(Detector::default());
}

#[unsafe(no_mangle)]
pub extern "C" fn init(rate: f64, window: usize, now: f64) {
    STATE.with_borrow_mut(|s| {
        s.rate = rate;
        s.history.resize(window.max(1), (0., 0));
        s.last = now;
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate(len: usize) -> *mut f32 {
    // Only called at setup or when a previously unseen larger input arrives.
    // JS recreates its view after this call in case linear memory moved.
    STATE.with_borrow_mut(|s| {
        s.samples.resize(len, 0.);
        s.samples.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn configure(threshold: f64, reference: f64, hold: f64, adaptive: bool) {
    STATE.with_borrow_mut(|s| {
        s.threshold = threshold;
        s.reference = reference;
        s.hold = hold;
        s.adaptive = adaptive
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn reset(frame: f64) {
    STATE.with_borrow_mut(|s| {
        s.history.fill((0., 0));
        s.next = 0;
        s.floor = 0.;
        s.level = 0.;
        s.last = frame;
        s.silent = false
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn process(frames: usize, channels: usize, frame: f64) -> i32 {
    STATE.with_borrow_mut(|s| s.tick(frames, channels, frame))
}

#[unsafe(no_mangle)]
pub extern "C" fn level() -> f64 {
    STATE.with_borrow(|s| s.level)
}

#[unsafe(no_mangle)]
pub extern "C" fn edge() -> f64 {
    STATE.with_borrow(|s| s.edge)
}
