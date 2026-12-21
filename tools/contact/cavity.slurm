#!/bin/bash
#SBATCH --job-name=highwire-creaselight
#SBATCH --partition=gpu-h200
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=2
#SBATCH --mem=8G
#SBATCH --gres=gpu:1
#SBATCH --time=00:05:00
#SBATCH --no-requeue
#SBATCH --output=visibility-%j.log
set -eo pipefail
umask 077
cd "$SLURM_SUBMIT_DIR"
sha256sum -c SHA256SUMS
test ! -e suit.ao
module load gcc/13.4.0 cuda/12.9.1
nvcc -std=c++17 -arch=sm_90 -O3 cavity.cu -o cavity
./cavity
sha256sum suit.ao
