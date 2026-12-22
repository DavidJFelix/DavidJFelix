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
            Self::Overflow => write!(f, "the travelled distance overflowed u64"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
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

fn walk(program: &str) -> Result<u64, Error> {
    let (_, total) = program
        .chars()
        .map(|ch| Color::from_char(ch).ok_or(Error::UnknownColor(ch)))
        .try_fold((Color::Red, 0_u64), |(at, total), step| {
            let step = step?;
            let total = total
                .checked_add(distance(at, step))
                .ok_or(Error::Overflow)?;
            Ok::<_, Error>((step, total))
        })?;
    Ok(total)
}

fn run() -> Result<u64, Error> {
    let program = std::io::read_to_string(std::io::stdin())?;
    walk(program.trim())
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(total) => {
            println!("{total}");
            std::process::ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            std::process::ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Error, walk};

    fn total(program: &str) -> Result<u64, String> {
        walk(program).map_err(|error| error.to_string())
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
    }

    #[test]
    fn unknown_color_is_an_error() {
        assert!(
            matches!(walk("rx"), Err(Error::UnknownColor('x'))),
            "rx must report the unknown color"
        );
    }
}
