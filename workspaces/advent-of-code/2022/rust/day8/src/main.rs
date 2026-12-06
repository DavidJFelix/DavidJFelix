use std::fs;

use color_eyre::eyre::eyre;

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day8.txt");

struct Tree {
    height: u32,
    // The heights of the other trees in each direction, nearest first.
    sight_lines: [Vec<u32>; 4],
}

impl Tree {
    fn at(grid: &[Vec<u32>], row: usize, col: usize) -> Option<Self> {
        let heights = grid.get(row)?;
        let column = grid
            .iter()
            .map(|line| line.get(col).copied())
            .collect::<Option<Vec<u32>>>()?;
        let (left, here_and_right) = heights.split_at_checked(col)?;
        let (&height, right) = here_and_right.split_first()?;
        let (up, here_and_down) = column.split_at_checked(row)?;
        let (_, down) = here_and_down.split_first()?;
        Some(Self {
            height,
            sight_lines: [
                left.iter().rev().copied().collect(),
                right.to_vec(),
                up.iter().rev().copied().collect(),
                down.to_vec(),
            ],
        })
    }

    fn is_visible(&self) -> bool {
        self.sight_lines
            .iter()
            .any(|line| line.iter().all(|&other| other < self.height))
    }

    fn scenic_score(&self) -> Option<usize> {
        self.sight_lines.iter().try_fold(1_usize, |score, line| {
            let viewing_distance = line
                .iter()
                .position(|&other| other >= self.height)
                .map_or(Some(line.len()), |blocker| blocker.checked_add(1))?;
            score.checked_mul(viewing_distance)
        })
    }
}

fn parse_grid(contents: &str) -> color_eyre::Result<Vec<Vec<u32>>> {
    contents
        .lines()
        .map(|line| {
            line.chars()
                .map(|digit| {
                    digit
                        .to_digit(10)
                        .ok_or_else(|| eyre!("not a digit: {digit:?}"))
                })
                .collect()
        })
        .collect()
}

fn main() -> color_eyre::Result<()> {
    color_eyre::install()?;

    let contents = fs::read_to_string(INPUT_PATH)?;
    let grid = parse_grid(&contents)?;
    let trees = grid
        .iter()
        .enumerate()
        .flat_map(|(row, heights)| (0..heights.len()).map(move |col| (row, col)))
        .map(|(row, col)| Tree::at(&grid, row, col).ok_or_else(|| eyre!("the grid is not square")))
        .collect::<color_eyre::Result<Vec<_>>>()?;

    let p1 = trees.iter().filter(|tree| tree.is_visible()).count();
    println!("{p1}");

    let p2 = trees
        .iter()
        .map(Tree::scenic_score)
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| eyre!("a scenic score does not fit in a usize"))?
        .into_iter()
        .max()
        .unwrap_or_default();
    println!("{p2}");
    Ok(())
}
