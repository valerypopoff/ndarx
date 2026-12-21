set -euo pipefail
mkdir -p "$1" prior
major=$(node -p 'process.versions.node.split(".")[0]')
exec > >(tee "$1/$major-paired.log") 2>&1
export RAYON_NUM_THREADS=1 NDARX_FORCE_WASM=1
if [[ ! -d prior/dist ]];then
 cp -R dist prior/dist
 cp -R filter-before prior/wasm-dist
 cp package.json prior/
fi
for order in old new new old old new;do
 node paired.mjs "$order" solo
 node paired.mjs "$order" mixed
done
