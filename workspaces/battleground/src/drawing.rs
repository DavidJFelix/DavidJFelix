use core::iter;
use core::time::Duration;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use battleground_tree::drawing::{Drawing, draw};
use battleground_tree::material::Material;
use battleground_tree::section::{Section, View, sections};
use battleground_tree::tree::Tree;
use bevy::camera::visibility::RenderLayers;
use bevy::math::DVec3;
use bevy::platform::time::Instant;
use bevy::prelude::{
    App, Assets, Camera3d, ChildOf, Children, Commands, Component, Entity, GlobalTransform, Handle,
    IntoScheduleConfigs, Mesh, Mesh3d, MeshMaterial3d, Plugin, Query, Reflect, ResMut, Single,
    StandardMaterial, Transform, Update, Vec3, Visibility, With, error,
};
use bevy::tasks::futures::check_ready;
use bevy::tasks::{AsyncComputeTaskPool, Task};

use crate::surface::{outline_mesh, surface_mesh};

// Only a camera that is on this layer shows the block outlines.
pub const OUTLINE_LAYER: usize = 1;

// At 28, blocks are 25 cm up to about 14 m away, then 50 cm up to about 28 m, then 1 m.
const REACH: f64 = 28.0;

// A section is 16 blocks wide.
const SECTION_LEVELS: i8 = 4;

// A browser draws between two frames, on the thread of the picture. More time here makes the
// picture less smooth, and less time makes new detail appear later.
const TIME_PER_TASK: Duration = Duration::from_millis(4);

// Draws each `DrawnTree` for the place of the camera.
#[derive(Clone, Copy, Debug, Default)]
pub struct DrawnTreePlugin;

impl Plugin for DrawnTreePlugin {
    fn build(&self, app: &mut App) {
        app.register_type::<DrawnTree>()
            .register_type::<DrawnSection>()
            .register_type::<Redraw>()
            .add_systems(
                Update,
                (
                    finish_tasks,
                    show_finished_redraws,
                    plan_redraws,
                    start_tasks,
                )
                    .chain(),
            );
    }
}

// Each section that the plugin draws is a child of the entity with this component.
#[derive(Clone, Component, Debug, Reflect)]
#[reflect(from_reflect = false)]
#[require(Redraw, Transform, Visibility)]
pub struct DrawnTree {
    #[reflect(ignore)]
    pub tree: Arc<Tree>,
    pub smallest: i8,
    pub dirt: Handle<StandardMaterial>,
    pub stone: Handle<StandardMaterial>,
    pub outlines: Handle<StandardMaterial>,
}

#[derive(Clone, Component, Copy, Debug, Reflect)]
#[reflect(from_reflect = false)]
pub struct DrawnSection {
    #[reflect(ignore)]
    pub section: Section,
    pub triangle_count: usize,
}

// The old sections stay visible until all the new ones are ready, so there is never a hole.
#[derive(Component, Debug, Default, Reflect)]
#[reflect(from_reflect = false)]
struct Redraw {
    drawn_from: Option<Vec3>,
    #[reflect(ignore)]
    to_draw: Arc<Mutex<Vec<Section>>>,
    #[reflect(ignore)]
    tasks: Vec<Task<Vec<FinishedSection>>>,
    old: Vec<Entity>,
    new: Vec<Entity>,
}

impl Redraw {
    fn has_more_to_draw(&self) -> bool {
        self.to_draw.lock().is_ok_and(|to_draw| !to_draw.is_empty())
    }

    fn is_running(&self) -> bool {
        !self.tasks.is_empty() || self.has_more_to_draw()
    }
}

#[derive(Debug)]
struct FinishedSection {
    drawn: DrawnSection,
    parts: Vec<Part>,
}

#[derive(Debug)]
struct Part {
    mesh: Mesh,
    material: Handle<StandardMaterial>,
    layer: usize,
}

fn plan_redraws(
    camera: Single<'_, '_, &GlobalTransform, With<Camera3d>>,
    mut trees: Query<'_, '_, (&DrawnTree, &GlobalTransform, Option<&Children>, &mut Redraw)>,
    drawn_sections: Query<'_, '_, (Entity, &DrawnSection)>,
) {
    let camera = camera.into_inner().translation();
    for (drawn_tree, place, children, mut redraw) in &mut trees {
        let eye = place.affine().inverse().transform_point3(camera);
        if redraw.is_running() || redraw.drawn_from == Some(eye) {
            continue;
        }
        let view = view_from(eye, drawn_tree.smallest);
        let mut old: HashMap<Section, Entity> = drawn_sections
            .iter_many(children.into_iter().flatten())
            .filter_map(Result::ok)
            .map(|(entity, drawn)| (drawn.section, entity))
            .collect();
        let to_draw = sections(&drawn_tree.tree, &view)
            .into_iter()
            .filter(|section| old.remove(section).is_none())
            .collect();
        *redraw = Redraw {
            drawn_from: Some(eye),
            to_draw: Arc::new(Mutex::new(to_draw)),
            old: old.into_values().collect(),
            ..Redraw::default()
        };
    }
}

fn view_from(eye: Vec3, smallest: i8) -> View {
    View {
        eye: DVec3::from(eye).to_array(),
        smallest,
        reach: REACH,
        section_levels: SECTION_LEVELS,
    }
}

fn start_tasks(mut trees: Query<'_, '_, (&DrawnTree, &mut Redraw)>) {
    let pool = AsyncComputeTaskPool::get();
    for (drawn_tree, mut redraw) in &mut trees {
        while redraw.tasks.len() < pool.thread_num() && redraw.has_more_to_draw() {
            let drawn_tree = drawn_tree.clone();
            let to_draw = Arc::clone(&redraw.to_draw);
            let task = pool.spawn(async move { draw_for_a_moment(&drawn_tree, &to_draw) });
            redraw.tasks.push(task);
        }
    }
}

fn draw_for_a_moment(
    drawn_tree: &DrawnTree,
    to_draw: &Mutex<Vec<Section>>,
) -> Vec<FinishedSection> {
    let start = Instant::now();
    let next = || {
        if start.elapsed() < TIME_PER_TASK {
            to_draw.lock().ok()?.pop()
        } else {
            None
        }
    };
    iter::from_fn(next)
        .map(|section| draw_section(drawn_tree, section))
        .collect()
}

fn draw_section(drawn_tree: &DrawnTree, section: Section) -> FinishedSection {
    let drawing = draw(&drawn_tree.tree, &section).unwrap_or_else(|problem| {
        error!("cannot draw a section of the tree: {problem}");
        Drawing::default()
    });
    let parts = [
        (surface_mesh(&drawing, Material::Dirt), &drawn_tree.dirt, 0),
        (
            surface_mesh(&drawing, Material::SmoothStone),
            &drawn_tree.stone,
            0,
        ),
        (
            outline_mesh(&drawing.blocks),
            &drawn_tree.outlines,
            OUTLINE_LAYER,
        ),
    ];
    FinishedSection {
        drawn: DrawnSection {
            section,
            triangle_count: drawing.triangles.len(),
        },
        parts: parts
            .into_iter()
            .filter_map(|(mesh, material, layer)| {
                Some(Part {
                    mesh: mesh?,
                    material: material.clone(),
                    layer,
                })
            })
            .collect(),
    }
}

// Bevy sends a hidden mesh to the graphics card too, so that work is also spread over the frames.
fn finish_tasks(
    mut commands: Commands<'_, '_>,
    mut meshes: ResMut<'_, Assets<Mesh>>,
    mut trees: Query<'_, '_, (Entity, &mut Redraw), With<DrawnTree>>,
) {
    for (tree, mut redraw) in &mut trees {
        let mut finished = Vec::new();
        redraw.tasks.retain_mut(|task| {
            let result = check_ready(task);
            let is_running = result.is_none();
            finished.extend(result.into_iter().flatten());
            is_running
        });
        for FinishedSection { drawn, parts } in finished {
            let section = commands
                .spawn((
                    drawn,
                    Transform::default(),
                    Visibility::Hidden,
                    ChildOf(tree),
                ))
                .id();
            for part in parts {
                commands.spawn((
                    Mesh3d(meshes.add(part.mesh)),
                    MeshMaterial3d(part.material),
                    RenderLayers::layer(part.layer),
                    ChildOf(section),
                ));
            }
            redraw.new.push(section);
        }
    }
}

fn show_finished_redraws(
    mut commands: Commands<'_, '_>,
    mut trees: Query<'_, '_, &mut Redraw, With<DrawnTree>>,
) {
    for mut redraw in &mut trees {
        if redraw.is_running() {
            continue;
        }
        for section in redraw.new.drain(..) {
            commands.entity(section).insert(Visibility::Inherited);
        }
        for section in redraw.old.drain(..) {
            // cSpell:words despawn
            commands.entity(section).despawn();
        }
    }
}

#[cfg(test)]
mod tests {
    use core::time::Duration;
    use std::collections::BTreeSet;
    use std::sync::Arc;

    use battleground_tree::section::{Section, sections};
    use bevy::prelude::{
        App, Assets, Camera3d, Entity, GlobalTransform, Handle, Mesh, MinimalPlugins, Vec3,
        Visibility, With,
    };

    use super::{DrawnSection, DrawnTree, DrawnTreePlugin, view_from};
    use crate::scene;

    const START: Vec3 = Vec3::new(22.0, 11.5, 3.0);

    fn app() -> App {
        let mut app = App::new();
        app.add_plugins((MinimalPlugins, DrawnTreePlugin))
            .init_resource::<Assets<Mesh>>();
        app.world_mut().spawn(DrawnTree {
            tree: Arc::new(scene::build()),
            smallest: scene::LEVELS.smallest,
            dirt: Handle::default(),
            stone: Handle::default(),
            outlines: Handle::default(),
        });
        app.world_mut().spawn((
            Camera3d::default(),
            GlobalTransform::from_translation(START),
        ));
        app
    }

    fn move_camera_to(app: &mut App, eye: Vec3) {
        let world = app.world_mut();
        let mut cameras = world.query_filtered::<&mut GlobalTransform, With<Camera3d>>();
        for mut place in cameras.iter_mut(world) {
            *place = GlobalTransform::from_translation(eye);
        }
    }

    fn visible_sections(app: &mut App) -> Vec<(Entity, Section)> {
        let world = app.world_mut();
        world
            .query::<(Entity, &DrawnSection, &Visibility)>()
            .iter(world)
            .filter(|&(_, _, visibility)| visibility != Visibility::Hidden)
            .map(|(entity, drawn, _)| (entity, drawn.section))
            .collect()
    }

    fn are_the_sections_seen_from(shown: &[(Entity, Section)], eye: Vec3) -> bool {
        let expected = sections(&scene::build(), &view_from(eye, scene::LEVELS.smallest));
        shown.len() == expected.len()
            && expected
                .iter()
                .all(|section| shown.iter().any(|(_, other)| other == section))
    }

    // Runs frames until the picture changes.
    fn next_picture(app: &mut App) -> Vec<(Entity, Section)> {
        let before = visible_sections(app);
        for _ in 0..10_000 {
            app.update();
            let now = visible_sections(app);
            if now != before {
                return now;
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        before
    }

    #[test]
    fn a_picture_never_mixes_the_sections_of_two_views() {
        let mut app = app();
        let first = next_picture(&mut app);
        assert!(are_the_sections_seen_from(&first, START), "first picture");
        let eye = START - Vec3::X * 4.0;
        move_camera_to(&mut app, eye);
        let second = next_picture(&mut app);
        assert!(are_the_sections_seen_from(&second, eye), "second picture");
    }

    #[test]
    fn a_move_keeps_the_sections_that_do_not_change() {
        let mut app = app();
        let first: BTreeSet<Entity> = next_picture(&mut app)
            .into_iter()
            .map(|(entity, _)| entity)
            .collect();
        move_camera_to(&mut app, START - Vec3::X * 0.5);
        let second = next_picture(&mut app);
        let kept = second
            .iter()
            .filter(|(entity, _)| first.contains(entity))
            .count();
        assert!(kept > second.len() / 2, "kept {kept} of {}", second.len());
        assert!(kept < second.len(), "the move changes some sections");
    }
}
