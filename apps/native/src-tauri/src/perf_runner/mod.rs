//! Native high-concurrency performance runner module.

mod engine;
mod helpers;
mod metrics;
mod request_builder;
mod types;

use std::collections::HashMap;
use tauri::{AppHandle, State};

pub use types::{CapacityInfo, NativePerfRunInput, PerfRunnerManager, StartRunResult};

#[tauri::command]
pub fn check_performance_capacity() -> CapacityInfo {
    engine::check_performance_capacity_impl()
}

#[tauri::command]
pub async fn stop_performance_run(
    run_id: String,
    manager: State<'_, PerfRunnerManager>,
) -> Result<(), String> {
    engine::stop_performance_run_impl(&run_id, manager.inner());
    Ok(())
}

#[tauri::command]
pub async fn update_performance_variables(
    run_id: String,
    variables: HashMap<String, String>,
    manager: State<'_, PerfRunnerManager>,
) -> Result<(), String> {
    engine::update_performance_variables_impl(&run_id, variables, manager.inner());
    Ok(())
}

#[tauri::command]
pub async fn start_performance_run(
    app: AppHandle,
    input: NativePerfRunInput,
    manager: State<'_, PerfRunnerManager>,
) -> Result<StartRunResult, String> {
    engine::start_performance_run_impl(app, input, manager.inner()).await
}
