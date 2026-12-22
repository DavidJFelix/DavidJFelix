use std::collections::BTreeMap;

const CYCLE_LEN: u64 = 6;

#[derive(Debug)]
enum Error {
    Io(std::io::Error),
    UnknownColor(char),
    Overflow,
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(error) => write!(f, "could not read the program: {error}"),
            Self::UnknownColor(ch) => write!(f, "unknown waypoint color: {ch}"),
            Self::Overflow => write!(f, "the traveled distance overflowed u64"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Color {
    Red,
    Orange,
    Yellow,
    Green,
    Blue,
    Violet,
}

impl Color {
    const fn from_char(ch: char) -> Option<Self> {
        match ch {
            'r' => Some(Self::Red),
            'o' => Some(Self::Orange),
            'y' => Some(Self::Yellow),
            'g' => Some(Self::Green),
            'b' => Some(Self::Blue),
            'v' => Some(Self::Violet),
            _ => None,
        }
    }

    const fn position(self) -> u64 {
        match self {
            Self::Red => 0,
            Self::Orange => 1,
            Self::Yellow => 2,
            Self::Green => 3,
            Self::Blue => 4,
            Self::Violet => 5,
        }
    }
}

const fn distance(from: Color, to: Color) -> u64 {
    match to
        .position()
        .wrapping_add(CYCLE_LEN)
        .wrapping_sub(from.position())
        % CYCLE_LEN
    {
        0 => CYCLE_LEN,
        ahead => ahead,
    }
}

fn parse(program: &str) -> Result<Vec<Color>, Error> {
    program
        .chars()
        .map(|ch| Color::from_char(ch).ok_or(Error::UnknownColor(ch)))
        .collect()
}

fn checked_total(total: u64, step: u64) -> Result<u64, Error> {
    total.checked_add(step).ok_or(Error::Overflow)
}

fn walk(program: &str) -> Result<u64, Error> {
    let (_, total) = parse(program)?
        .into_iter()
        .try_fold((Color::Red, 0), |(at, total), step| {
            Ok::<_, Error>((step, checked_total(total, distance(at, step))?))
        })?;
    Ok(total)
}

fn color_counts(program: &str) -> Result<BTreeMap<Color, u64>, Error> {
    Ok(parse(program)?
        .into_iter()
        .fold(BTreeMap::new(), |mut counts, color| {
            counts
                .entry(color)
                .and_modify(|count: &mut u64| *count = count.saturating_add(1))
                .or_insert(1);
            counts
        }))
}

fn most_distant(at: Color, remaining: &BTreeMap<Color, u64>) -> Option<Color> {
    remaining
        .iter()
        .filter(|(_, count)| **count > 0)
        .map(|(color, _)| *color)
        .max_by_key(|color| distance(at, *color))
}

fn use_one(remaining: &mut BTreeMap<Color, u64>, color: Color) {
    if let Some(count) = remaining.get_mut(&color) {
        *count = count.saturating_sub(1);
    }
}

fn ranked_walk(program: &str) -> Result<u64, Error> {
    let mut remaining = color_counts(program)?;
    let mut at = Color::Red;
    let mut total = 0;
    while let Some(next) = most_distant(at, &remaining) {
        use_one(&mut remaining, next);
        total = checked_total(total, distance(at, next))?;
        at = next;
    }
    Ok(total)
}

fn run() -> Result<(u64, u64), Error> {
    let program = std::io::read_to_string(std::io::stdin())?;
    let program = program.trim();
    Ok((walk(program)?, ranked_walk(program)?))
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok((first, second)) => {
            println!("{first}");
            println!("{second}");
            std::process::ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            std::process::ExitCode::FAILURE
        }
    }
}

// cspell:disable

#[cfg(test)]
mod tests {
    use super::{Error, ranked_walk, walk};

    fn total(program: &str) -> Result<u64, String> {
        walk(program).map_err(|error| error.to_string())
    }

    fn ranked_total(program: &str) -> Result<u64, String> {
        ranked_walk(program).map_err(|error| error.to_string())
    }

    #[test]
    fn puzzle_examples() {
        assert_eq!(total("obbvb"), Ok(16), "obbvb");
        assert_eq!(total("roygbv"), Ok(11), "roygbv");
        assert_eq!(total("vbgyor"), Ok(30), "vbgyor");
        assert_eq!(total("vvvvvv"), Ok(35), "vvvvvv");
    }

    #[test]
    fn same_color_repeats_a_full_cycle() {
        assert_eq!(total("r"), Ok(6), "r");
        assert_eq!(total("rr"), Ok(12), "rr");
        assert_eq!(total("v"), Ok(5), "v");
    }

    #[test]
    fn adjacent_colors_are_one_apart() {
        assert_eq!(total("o"), Ok(1), "o");
        assert_eq!(total("ob"), Ok(4), "ob");
        assert_eq!(total("bo"), Ok(7), "bo");
    }

    #[test]
    fn empty_program_travels_nowhere() {
        assert_eq!(total(""), Ok(0), "empty");
        assert_eq!(ranked_total(""), Ok(0), "empty ranked");
    }

    #[test]
    fn unknown_color_is_an_error() {
        assert!(
            matches!(walk("rx"), Err(Error::UnknownColor('x'))),
            "rx must report the unknown color"
        );
        assert!(
            matches!(ranked_walk("rx"), Err(Error::UnknownColor('x'))),
            "rx must report the unknown color when ranked"
        );
    }

    #[test]
    fn ranked_examples() {
        assert_eq!(ranked_total("rybryb"), Ok(32), "rybryb");
        assert_eq!(ranked_total("vrvbvg"), Ok(33), "vrvbvg");
        assert_eq!(ranked_total("groovyyoyo"), Ok(55), "groovyyoyo");
        assert_eq!(
            ranked_total("roygbvroygbvroygbv"),
            Ok(103),
            "roygbvroygbvroygbv"
        );
    }
}

// cspell:enable
