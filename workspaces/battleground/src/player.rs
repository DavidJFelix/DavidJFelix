use bevy::math::Vec2;

// In world units.
pub const ARENA_HALF_SIZE: f32 = 300.0;
pub const PLAYER_SPEED: f32 = 250.0;

pub struct MoveParams {
    pub position: Vec2,
    // Not normalized: `next_position` normalizes it, so a diagonal is not faster.
    pub direction: Vec2,
    pub delta_seconds: f32,
}

pub fn next_position(params: &MoveParams) -> Vec2 {
    let distance = PLAYER_SPEED * params.delta_seconds;
    params
        .direction
        .normalize_or_zero()
        .mul_add(Vec2::splat(distance), params.position)
        .clamp(Vec2::splat(-ARENA_HALF_SIZE), Vec2::splat(ARENA_HALF_SIZE))
}

#[cfg(test)]
mod tests {
    use super::{ARENA_HALF_SIZE, MoveParams, PLAYER_SPEED, next_position};
    use bevy::math::Vec2;

    #[test]
    fn moves_at_player_speed() {
        let position = next_position(&MoveParams {
            position: Vec2::ZERO,
            direction: Vec2::X,
            delta_seconds: 0.5,
        });
        assert_eq!(
            position,
            Vec2::new(PLAYER_SPEED * 0.5, 0.0),
            "half a second at full speed"
        );
    }

    #[test]
    fn diagonal_is_not_faster() {
        let position = next_position(&MoveParams {
            position: Vec2::ZERO,
            direction: Vec2::ONE,
            delta_seconds: 1.0,
        });
        assert!(
            (position.length() - PLAYER_SPEED).abs() < 1e-3,
            "a diagonal move covers {} units in one second, not {PLAYER_SPEED}",
            position.length()
        );
    }

    #[test]
    fn stays_inside_the_arena() {
        let position = next_position(&MoveParams {
            position: Vec2::splat(ARENA_HALF_SIZE - 1.0),
            direction: Vec2::ONE,
            delta_seconds: 10.0,
        });
        assert_eq!(
            position,
            Vec2::splat(ARENA_HALF_SIZE),
            "the arena corner stops the player"
        );
    }

    #[test]
    fn no_input_stays_still() {
        let start = Vec2::new(10.0, -20.0);
        let position = next_position(&MoveParams {
            position: start,
            direction: Vec2::ZERO,
            delta_seconds: 1.0,
        });
        assert_eq!(position, start, "no input, no movement");
    }
}
