// A block and what touches it: 3 steps along each axis, with the block in the middle.

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Step {
    Low,
    Middle,
    High,
}

// Steps along x, y, and z.
pub type Offset = [Step; 3];

pub const CENTER: Offset = [Step::Middle; 3];

pub const AXES: [[bool; 3]; 3] = [
    [true, false, false],
    [false, true, false],
    [false, false, true],
];

pub const FACES: [Offset; 6] = [
    [Step::Low, Step::Middle, Step::Middle],
    [Step::High, Step::Middle, Step::Middle],
    [Step::Middle, Step::Low, Step::Middle],
    [Step::Middle, Step::High, Step::Middle],
    [Step::Middle, Step::Middle, Step::Low],
    [Step::Middle, Step::Middle, Step::High],
];

pub const CORNERS: [Offset; 8] = [
    [Step::Low, Step::Low, Step::Low],
    [Step::High, Step::Low, Step::Low],
    [Step::Low, Step::High, Step::Low],
    [Step::High, Step::High, Step::Low],
    [Step::Low, Step::Low, Step::High],
    [Step::High, Step::Low, Step::High],
    [Step::Low, Step::High, Step::High],
    [Step::High, Step::High, Step::High],
];

impl Step {
    pub const ALL: [Self; 3] = [Self::Low, Self::Middle, Self::High];

    pub const fn is_middle(self) -> bool {
        matches!(self, Self::Middle)
    }

    pub const fn opposite(self) -> Self {
        match self {
            Self::Low => Self::High,
            Self::Middle => Self::Middle,
            Self::High => Self::Low,
        }
    }

    pub const fn sign(self) -> f64 {
        match self {
            Self::Low => -1.0,
            Self::Middle => 0.0,
            Self::High => 1.0,
        }
    }
}

pub fn keep([x, y, z]: Offset, [keep_x, keep_y, keep_z]: [bool; 3]) -> Offset {
    let on = |step, is_kept| if is_kept { step } else { Step::Middle };
    [on(x, keep_x), on(y, keep_y), on(z, keep_z)]
}

pub fn without(whole: Offset, part: Offset) -> Offset {
    keep(whole, part.map(Step::is_middle))
}

// On an axis that both offsets use, the first one wins.
pub fn join([x, y, z]: Offset, [more_x, more_y, more_z]: Offset) -> Offset {
    let both = |step: Step, more: Step| if step.is_middle() { more } else { step };
    [both(x, more_x), both(y, more_y), both(z, more_z)]
}

pub fn edge_sides(edge: Offset) -> [Offset; 2] {
    let first = AXES
        .iter()
        .map(|&axis| keep(edge, axis))
        .find(|&side| side != CENTER)
        .unwrap_or(CENTER);
    [first, without(edge, first)]
}

// Some blocks repeat when the point is not a corner.
pub fn blocks_at(point: Offset) -> impl Iterator<Item = Offset> {
    CORNERS
        .iter()
        .map(move |corner| keep(point, corner.map(|step| step == Step::High)))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Three<T> {
    low: T,
    middle: T,
    high: T,
}

impl<T> Three<T> {
    pub fn from_fn(make: impl Fn(Step) -> T) -> Self {
        Self {
            low: make(Step::Low),
            middle: make(Step::Middle),
            high: make(Step::High),
        }
    }

    pub const fn at(&self, step: Step) -> &T {
        match step {
            Step::Low => &self.low,
            Step::Middle => &self.middle,
            Step::High => &self.high,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Cube<T>(Three<Three<Three<T>>>);

impl<T: Copy> Cube<T> {
    pub fn from_fn(make: impl Fn(Offset) -> T) -> Self {
        Self(Three::from_fn(|x| {
            Three::from_fn(|y| Three::from_fn(|z| make([x, y, z])))
        }))
    }

    pub const fn at(&self, [x, y, z]: Offset) -> T {
        *self.0.at(x).at(y).at(z)
    }

    pub fn map<U: Copy>(&self, change: impl Fn(T) -> U) -> Cube<U> {
        Cube::from_fn(|offset| change(self.at(offset)))
    }

    pub fn all(&self, test: impl Fn(T) -> bool) -> bool {
        Step::ALL.iter().all(|&x| {
            Step::ALL
                .iter()
                .all(|&y| Step::ALL.iter().all(|&z| test(self.at([x, y, z]))))
        })
    }
}
