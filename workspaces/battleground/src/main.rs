mod player;

use bevy::prelude::*;
use player::{ARENA_HALF_SIZE, MoveParams, next_position};

const PLAYER_SIZE: f32 = 32.0;

#[derive(Component)]
struct Player;

fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Battleground".into(),
                // Only the web build reads this flag.
                fit_canvas_to_parent: true,
                ..default()
            }),
            ..default()
        }))
        .add_systems(Startup, setup)
        .add_systems(Update, move_player)
        .run();
}

fn setup(mut commands: Commands) {
    commands.spawn(Camera2d);
    commands.spawn((
        Sprite::from_color(
            Color::srgb(0.15, 0.17, 0.2),
            Vec2::splat(ARENA_HALF_SIZE * 2.0 + PLAYER_SIZE),
        ),
        Transform::from_xyz(0.0, 0.0, -1.0),
    ));
    commands.spawn((
        Player,
        Sprite::from_color(Color::srgb(0.95, 0.45, 0.2), Vec2::splat(PLAYER_SIZE)),
        Transform::default(),
    ));
}

fn move_player(
    keys: Res<ButtonInput<KeyCode>>,
    time: Res<Time>,
    mut players: Query<&mut Transform, With<Player>>,
) {
    let axis = |negative: [KeyCode; 2], positive: [KeyCode; 2]| {
        let pressed = |codes: [KeyCode; 2]| keys.any_pressed(codes) as i8 as f32;
        pressed(positive) - pressed(negative)
    };
    let direction = Vec2::new(
        axis(
            [KeyCode::KeyA, KeyCode::ArrowLeft],
            [KeyCode::KeyD, KeyCode::ArrowRight],
        ),
        axis(
            [KeyCode::KeyS, KeyCode::ArrowDown],
            [KeyCode::KeyW, KeyCode::ArrowUp],
        ),
    );
    for mut transform in &mut players {
        let position = next_position(MoveParams {
            position: transform.translation.truncate(),
            direction,
            delta_seconds: time.delta_secs(),
        });
        transform.translation = position.extend(transform.translation.z);
    }
}
