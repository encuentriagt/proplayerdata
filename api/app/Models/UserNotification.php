<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class UserNotification extends Model
{
    use SoftDeletes;

    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'organization_id', 'player_id', 'kind', 'title', 'body', 'data', 'read_at'];

    protected function casts(): array
    {
        return ['data' => 'array', 'read_at' => 'datetime', 'acked_at' => 'datetime'];
    }

    public function payload(): array
    {
        return [
            'id' => $this->id, 'kind' => $this->kind, 'title' => $this->title, 'body' => $this->body,
            'data' => $this->data, 'organization_id' => $this->organization_id, 'player_id' => $this->player_id,
            'read' => $this->read_at !== null, 'acked_at' => $this->acked_at?->toIso8601String(), 'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
