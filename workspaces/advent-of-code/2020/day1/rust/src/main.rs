use std::{error::Error, fs};

use itertools::Itertools;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/input.txt");
const TARGET_SUM: u64 = 2020;

fn main() -> Result<(), Box<dyn Error>> {
    let input = fs::read_to_string(INPUT_PATH)?;
    let expenses = input
        .lines()
        .map(str::parse)
        .collect::<Result<Vec<u64>, _>>()?;
    for count in [2, 3] {
        let combination = find_expense_combination(&expenses, TARGET_SUM, count)
            .ok_or("no expenses sum to the target")?;
        println!("{}", combination.iter().product::<u64>());
    }
    Ok(())
}

fn find_expense_combination(expenses: &[u64], target_sum: u64, count: usize) -> Option<Vec<u64>> {
    expenses
        .iter()
        .copied()
        .combinations(count)
        .find(|combination| combination.iter().sum::<u64>() == target_sum)
}
