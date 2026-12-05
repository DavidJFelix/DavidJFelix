use std::{error::Error, fs, str::FromStr};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../inputs/day2.txt");

type Score = u64;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Play {
    Rock,
    Paper,
    Scissors,
}

impl Play {
    pub const fn from_opponent_play(opp_play: Self, outcome: Outcome) -> Self {
        match (opp_play, outcome) {
            (Self::Rock, Outcome::Draw)
            | (Self::Paper, Outcome::Loss)
            | (Self::Scissors, Outcome::Win) => Self::Rock,
            (Self::Rock, Outcome::Win)
            | (Self::Paper, Outcome::Draw)
            | (Self::Scissors, Outcome::Loss) => Self::Paper,
            (Self::Rock, Outcome::Loss)
            | (Self::Paper, Outcome::Win)
            | (Self::Scissors, Outcome::Draw) => Self::Scissors,
        }
    }
}

impl From<Play> for Score {
    fn from(play: Play) -> Self {
        match play {
            Play::Rock => 1,
            Play::Paper => 2,
            Play::Scissors => 3,
        }
    }
}

impl FromStr for Play {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        match text {
            "A" | "X" => Ok(Self::Rock),
            "B" | "Y" => Ok(Self::Paper),
            "C" | "Z" => Ok(Self::Scissors),
            _ => Err(format!("not a play: {text:?}")),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Outcome {
    Win,
    Loss,
    Draw,
}

impl Outcome {
    pub const fn between(opp_play: Play, my_play: Play) -> Self {
        match (opp_play, my_play) {
            (Play::Rock, Play::Paper)
            | (Play::Paper, Play::Scissors)
            | (Play::Scissors, Play::Rock) => Self::Win,
            (Play::Rock, Play::Rock)
            | (Play::Paper, Play::Paper)
            | (Play::Scissors, Play::Scissors) => Self::Draw,
            (Play::Rock, Play::Scissors)
            | (Play::Paper, Play::Rock)
            | (Play::Scissors, Play::Paper) => Self::Loss,
        }
    }
}

impl FromStr for Outcome {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        match text {
            "X" => Ok(Self::Loss),
            "Y" => Ok(Self::Draw),
            "Z" => Ok(Self::Win),
            _ => Err(format!("not an outcome: {text:?}")),
        }
    }
}

impl From<Outcome> for Score {
    fn from(outcome: Outcome) -> Self {
        match outcome {
            Outcome::Loss => 0,
            Outcome::Draw => 3,
            Outcome::Win => 6,
        }
    }
}

fn round_score(outcome: Outcome, my_play: Play) -> Score {
    Score::from(outcome).saturating_add(Score::from(my_play))
}

fn main() -> Result<(), Box<dyn Error>> {
    let contents = fs::read_to_string(INPUT_PATH)?;
    let rounds = contents
        .lines()
        .map(|line| {
            line.split_once(' ')
                .ok_or_else(|| format!("not a round: {line:?}"))
        })
        .collect::<Result<Vec<(&str, &str)>, String>>()?;

    let p1_score = rounds
        .iter()
        .map(|&(opponent, mine)| {
            let opp_play = Play::from_str(opponent)?;
            let my_play = Play::from_str(mine)?;
            Ok(round_score(Outcome::between(opp_play, my_play), my_play))
        })
        .sum::<Result<Score, String>>()?;

    println!("{p1_score:?}");

    let p2_score = rounds
        .iter()
        .map(|&(opponent, wanted)| {
            let opp_play = Play::from_str(opponent)?;
            let outcome = Outcome::from_str(wanted)?;
            Ok(round_score(
                outcome,
                Play::from_opponent_play(opp_play, outcome),
            ))
        })
        .sum::<Result<Score, String>>()?;

    println!("{p2_score:?}");
    Ok(())
}
