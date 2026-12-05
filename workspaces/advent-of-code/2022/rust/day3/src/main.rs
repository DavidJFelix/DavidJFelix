use std::{error::Error, fs};

use itertools::Itertools;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day3.txt");
const PRIORITIES: &str = "0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

fn priority(item: char) -> usize {
    PRIORITIES
        .chars()
        .position(|letter| item == letter)
        .unwrap_or_default()
}

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let input: Vec<&str> = contents.lines().collect();

    let p1: usize = input
        .iter()
        .map(|line| {
            let (first, second) = line.split_at_checked(line.len() / 2).unwrap_or_default();
            first
                .chars()
                .find(|&item| second.contains(item))
                .map_or(0, priority)
        })
        .sum();

    println!("{p1:?}");

    let p2: usize = input
        .iter()
        .chunks(3)
        .into_iter()
        .map(|chunk| match chunk.collect::<Vec<_>>().as_slice() {
            [first, second, third] => first
                .chars()
                .find(|&item| second.contains(item) && third.contains(item))
                .map_or(0, priority),
            _ => 0,
        })
        .sum();

    println!("{p2:?}");
    Ok(())
}
