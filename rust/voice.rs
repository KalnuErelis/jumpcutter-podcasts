// SPDX-License-Identifier: AGPL-3.0-or-later
// Linked, zero-delay speech leveling for one media element per Wasm instance.
use std::cell::RefCell;

#[derive(Default)]
struct Voice {
    samples: Vec<f32>,
    rate: f64,
    energy: f64,
    lag: usize,
    motion: f64,
    contour: f64,
    rumble_threshold: f64,
    was_voiced: bool,
    gap: f64,
    gain: f64,
}

impl Voice {
    fn reset(&mut self) {
        self.energy = 0.0;
        self.motion = 0.0;
        self.contour = 0.0;
        self.was_voiced = false;
        self.gap = 1.0;
        self.gain = 1.0;
    }

    fn process(&mut self, frames: usize, channels: usize, volume: f64) {
        let count = frames.saturating_mul(channels);
        if count == 0
            || count > self.samples.len()
            || !volume.is_finite()
            || volume < f32::MIN_POSITIVE as f64
        {
            self.samples.fill(0.0);
            self.reset();
            return;
        }
        let audio = &mut self.samples[..count];
        // The player has already applied its gain. Undo it for measurement only.
        let volume = volume.min(1.0);
        let ceiling = 0.959_999 * volume;
        let threshold = if self.gain > 1.0 {
            0.16 * volume
        } else {
            ceiling
        } / self.gain;
        let dt = frames as f64 / self.rate;
        let mut energy = 0.0_f64;
        let mut strongest = 0;
        let mut peak = 0.0_f64;
        let mut ramp = frames;
        for (index, channel) in audio.chunks_exact_mut(frames).enumerate() {
            let mut sum = 0.0;
            for (i, sample) in channel.iter_mut().enumerate() {
                if !sample.is_finite() {
                    *sample = 0.0;
                }
                let x = *sample as f64;
                sum += x * x;
                if x.abs() > threshold {
                    ramp = ramp.min(i + 1);
                }
                peak = peak.max(x.abs());
            }
            // Use the loudest channel so a silent channel cannot inflate the gain.
            if sum > energy {
                energy = sum;
                strongest = index;
            }
        }
        // A single short lag can mistake bright speech for hiss, or a low
        // wash of colored noise for a voice. Compare changes at three lags
        // on the strongest channel. No history buffer or lookahead is needed.
        let x = &audio[strongest * frames..][..frames];
        let difference = |lag| {
            x.iter()
                .skip(lag)
                .zip(x)
                .map(|(&a, &b)| {
                    let d = a as f64 - b as f64;
                    d * d
                })
                .sum::<f64>()
        };
        let scale = frames as f64 * volume * volume;
        let variation = difference(self.lag);
        let slope = difference((self.lag / 4).max(1));
        let far = difference(self.lag * 8);
        // Reject low hum across zero crossings. Smooth the longer comparison
        // so an isolated fluctuation in room noise cannot open the gain gate.
        let motion = (variation - self.rumble_threshold * energy) / scale;
        self.motion += (motion - self.motion) * (dt / (0.012 + dt));
        let delta = (far - 11.0 * (variation - slope).max(0.0)) / scale;
        self.contour += (delta - self.contour) * (dt / (0.020 + dt));
        // Two ways to qualify. Low-frequency speech needs sustained movement.
        // Brighter voices can qualify on a smooth slope over nearby samples.
        let correlated = self.motion > 0.0
            && variation < 1.8 * energy
            && ((variation < 0.35 * energy && self.contour > 0.0) || slope < 0.13 * variation);
        energy /= scale;
        let voiced = energy > 0.0015_f64.powi(2) && correlated;
        self.gap = if voiced && self.was_voiced {
            0.0
        } else {
            self.gap + dt
        };
        self.was_voiced = voiced;

        let tau = if energy > self.energy { 0.018 } else { 0.085 };
        self.energy += (energy - self.energy) * (dt / (tau + dt));
        let level = self.energy.sqrt();

        // Leave comfortably recorded speech alone. Hold the gain through short
        // gaps between syllables, then ease back to unity in longer pauses.
        let target = if level > 0.135 {
            (0.135 / level).sqrt().max(0.5)
        } else if level >= 0.075 || self.gap > 0.080 {
            1.0
        } else if self.gap > 0.0 {
            self.gain
        } else {
            (0.075 / level).sqrt().min(3.0)
        };
        let tau = if self.gap > 0.080 {
            0.045
        } else if target < self.gain {
            0.015
        } else {
            0.090
        };
        let next = self.gain + (target - self.gain) * (dt / (tau + dt));
        // Scan only this render quantum. Reach a safe gain by the first
        // excessive sample, then hold it. All channels follow the same ramp.
        // A loud reply needs to shed the last speaker’s boost immediately.
        // Bound the boost by this block’s RMS as well as the sample ceiling.
        let onset = (0.100 / energy.sqrt()).max(1.0);
        let limit = onset.min(ceiling / peak);
        let next = next.min(limit);
        if peak == 0.0 || (self.gain as f32 == 1.0 && next as f32 == 1.0) {
            self.gain = next;
            return;
        }
        if self.gain <= limit {
            ramp = frames;
        }
        let step = (next - self.gain) / ramp as f64;
        for channel in audio.chunks_exact_mut(frames) {
            for (i, sample) in channel[..ramp - 1].iter_mut().enumerate() {
                *sample *= (self.gain + step * (i + 1) as f64) as f32;
            }
            for sample in &mut channel[ramp - 1..] {
                *sample *= next as f32;
            }
        }
        self.gain = next;
    }
}

thread_local! {
    static VOICE: RefCell<Voice> = RefCell::new(Voice::default());
}

#[unsafe(no_mangle)]
pub extern "C" fn init(rate: f64) {
    VOICE.with_borrow_mut(|v| {
        v.rate = rate;
        v.lag = ((rate / 12000.0).round() as usize).max(1);
        v.rumble_threshold = (std::f64::consts::TAU * 85.0 * v.lag as f64 / rate).powi(2);
        v.reset();
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate(count: usize) -> *mut f32 {
    VOICE.with_borrow_mut(|v| {
        v.samples.resize(count, 0.0);
        v.samples.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn reset() {
    VOICE.with_borrow_mut(Voice::reset);
}

#[unsafe(no_mangle)]
pub extern "C" fn process(frames: usize, channels: usize, volume: f64) {
    VOICE.with_borrow_mut(|v| v.process(frames, channels, volume));
}

#[unsafe(no_mangle)]
pub extern "C" fn gain() -> f64 {
    VOICE.with_borrow(|v| v.gain)
}
