use std::{error::Error, fs};

use itertools::Itertools;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day1.txt");

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let input = contents
        .split("\n\n")
        // Remove the trailing newline group from the end
        .filter(|group| !group.is_empty())
        .map(|group| {
            group
                .split('\n')
                .map(|line| line.parse::<u64>().unwrap_or_default())
        });

    let p1_max_calories: u64 = input.clone().map(Iterator::sum).max().unwrap_or_default();

    println!("{p1_max_calories:?}");

    let p2_top_3_calories_sum: u64 = input
        .clone()
        .map(Iterator::sum::<u64>)
        .sorted()
        .rev()
        .take(3)
        .sum();

    println!("{p2_top_3_calories_sum:?}");
    Ok(())
}
