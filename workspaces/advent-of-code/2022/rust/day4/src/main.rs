use std::{error::Error, fs};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day4.txt");

#[derive(Clone, Copy)]
struct Sections {
    start: usize,
    end: usize,
}

impl Sections {
    fn parse(text: &str) -> Result<Self, Box<dyn Error>> {
        let (start, end) = text
            .split_once('-')
            .ok_or_else(|| format!("not a section range: {text:?}"))?;
        Ok(Self {
            start: start.parse()?,
            end: end.parse()?,
        })
    }

    const fn contains(self, other: Self) -> bool {
        self.start <= other.start && self.end >= other.end
    }

    const fn overlaps(self, other: Self) -> bool {
        self.start <= other.end && other.start <= self.end
    }
}

fn parse_pair(line: &str) -> Result<(Sections, Sections), Box<dyn Error>> {
    let (first, second) = line
        .split_once(',')
        .ok_or_else(|| format!("not a pair of section ranges: {line:?}"))?;
    Ok((Sections::parse(first)?, Sections::parse(second)?))
}

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let pairs = contents
        .lines()
        .filter(|line| !line.is_empty())
        .map(parse_pair)
        .collect::<Result<Vec<_>, _>>()?;

    let p1 = pairs
        .iter()
        .filter(|&&(first, second)| first.contains(second) || second.contains(first))
        .count();

    println!("{p1:?}");

    let p2 = pairs
        .iter()
        .filter(|&&(first, second)| first.overlaps(second))
        .count();

    println!("{p2:?}");
    Ok(())
}
