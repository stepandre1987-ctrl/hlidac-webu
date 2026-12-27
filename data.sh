#!/usr/bin/env bash
# Historie žije ve vlastní větvi, která má vždy jen jeden commit, takže repozitář neroste.
set -euo pipefail
vetev="$2"
case "$1" in
  nacti)
    stav=0
    git ls-remote --exit-code --heads origin "$vetev" >/dev/null || stav=$?
    if [ "$stav" -eq 0 ]; then
      git fetch -q --depth=1 origin "$vetev"
      git worktree add -q --detach data FETCH_HEAD
    elif [ "$stav" -eq 2 ]; then   # větev ještě neexistuje, začíná se s prázdnou historií
      git worktree add -q --detach --no-checkout data
      git -C data read-tree --empty
    else
      exit "$stav"                 # chyba sítě
    fi
    touch .data-nacteno
    ;;
  uloz)
    [ -f .data-nacteno ] || { echo "Historie se nenačetla, nic se neukládá."; exit 0; }
    cd data
    git add -A
    strom=$(git write-tree)
    commit=$(git -c user.name=hlidac -c user.email=hlidac@users.noreply.github.com commit-tree "$strom" -m "Stav hlídače")
    git push -qf origin "$commit:refs/heads/$vetev"
    ;;
esac
