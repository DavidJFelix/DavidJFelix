use std::str::FromStr;

use color_eyre::eyre::{OptionExt, eyre};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Left,
    Up,
    Down,
    Right,
}

impl FromStr for Direction {
    type Err = color_eyre::Report;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        match text {
            "L" => Ok(Self::Left),
            "U" => Ok(Self::Up),
            "D" => Ok(Self::Down),
            "R" => Ok(Self::Right),
            _ => Err(eyre!("not a valid direction: {text:?}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Movement {
    pub direction: Direction,
    pub distance: u64,
}

/// Parses one movement per line, such as `R 4`.
///
/// # Errors
///
/// Returns an error when a line has no space, an unknown direction, or a distance that is not a
/// whole number.
pub fn parse_movements(input: &str) -> color_eyre::Result<Vec<Movement>> {
    input
        .lines()
        .map(|line| {
            let (direction, distance) = line
                .split_once(' ')
                .ok_or_eyre(format!("not a movement: {line:?}"))?;
            Ok(Movement {
                direction: direction.parse()?,
                distance: distance.parse()?,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{Direction, Movement, parse_movements};

    #[test]
    fn parses_the_example_movements() {
        let movements = parse_movements("R 4\nU 4\nL 3\nD 1").ok();
        assert_eq!(
            movements,
            Some(vec![
                Movement {
                    direction: Direction::Right,
                    distance: 4
                },
                Movement {
                    direction: Direction::Up,
                    distance: 4
                },
                Movement {
                    direction: Direction::Left,
                    distance: 3
                },
                Movement {
                    direction: Direction::Down,
                    distance: 1
                },
            ]),
            "each line becomes one movement in order",
        );
    }

    #[test]
    fn rejects_an_unknown_direction() {
        assert!(parse_movements("X 4").is_err(), "X is not a direction");
    }

    #[test]
    fn rejects_a_line_without_a_distance() {
        assert!(parse_movements("R").is_err(), "a movement needs a distance");
    }
}
